import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardCheck,
  Code2,
  Database,
  FileSpreadsheet,
  Filter,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import {
  createRefundInApi,
  fetchAllRefundsFromApi,
  formatSheetDate,
  updateRefundInApi,
} from '../services/appsScriptApi';
import { formatCurrency, getLastFourDigits } from '../services/refundStorage';
import {
  BLUEPRINT_LIMITS,
  CONTACT_METHODS,
  CUSTOMER_TYPE_OPTIONS,
  CreateRefundPayload,
  CustomerType,
  InternalTeamRole,
  PIC_TEAMS,
  PicTeam,
  REASON_CODES,
  ReasonCode,
  RefundRecord,
  RefundStatus,
  STATUS_META,
  UpdateRefundPayload,
} from '../types/refund';
import { GoogleSheetsPanel } from './GoogleSheetsPanel';
import { StatusIndicator } from './StatusIndicator';

interface InternalPortalProps {
  isFormOpen: boolean;
  onToggleForm: (open: boolean) => void;
  onNotify: (msg: string) => void;
}

const REASON_OPTIONS = Object.values(REASON_CODES);
const CUSTOMER_TYPES = Object.values(CUSTOMER_TYPE_OPTIONS);
const PIC_OPTIONS = Object.values(PIC_TEAMS);
const STATUS_OPTIONS: RefundStatus[] = ['REQ', 'VER', 'APP', 'PAID', 'REJ'];

export function InternalPortal({
  isFormOpen,
  onToggleForm,
  onNotify,
}: InternalPortalProps) {
  const [records, setRecords] = useState<RefundRecord[]>([]);
  const [isLoadingData, setIsLoadingData] = useState(true);
  const [apiError, setApiError] = useState<string | null>(null);

  const [activeRole, setActiveRole] = useState<InternalTeamRole>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | RefundStatus>('ALL');
  const [typeFilter, setTypeFilter] = useState<'ALL' | CustomerType>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedAcctId, setSelectedAcctId] = useState<string | null>(null);
  const [isSheetsPanelOpen, setIsSheetsPanelOpen] = useState(false);

  // =========================================================================
  // State Form Registrasi Baru (CREATE)
  // =========================================================================
  const [acctId, setAcctId] = useState('');
  const [caseId, setCaseId] = useState('');
  const [namaPlg, setNamaPlg] = useState('');
  const [noTlp, setNoTlp] = useState('');
  const [alamat, setAlamat] = useState('');
  const [perumahan, setPerumahan] = useState('');
  const [kecamatan, setKecamatan] = useState('');
  const [kpp, setKpp] = useState('');
  const [customerType, setCustomerType] = useState<CustomerType>('NC');
  const [contactMethod, setContactMethod] = useState<string>(
    CONTACT_METHODS[0]
  );
  const [inputer, setInputer] = useState('');
  const [claimCode, setClaimCode] = useState<ReasonCode>('SLA-TECH');
  const [keterangan, setKeterangan] = useState('');
  const [nominalInput, setNominalInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // =========================================================================
  // State Form Update Progress (UPDATE)
  // =========================================================================
  const selectedRecord = useMemo(
    () =>
      records.find(
        (r) =>
          r.ACCT_ID.trim().toUpperCase() ===
          (selectedAcctId ?? '').trim().toUpperCase()
      ) ?? null,
    [records, selectedAcctId]
  );

  const [updateStatus, setUpdateStatus] = useState<RefundStatus>('REQ');
  const [updateCode, setUpdateCode] = useState<string>('SLA-TECH');
  const [updatePic, setUpdatePic] = useState<PicTeam>('TEKNIS');
  const [updateKeteranganCc, setUpdateKeteranganCc] = useState('');
  const [updateKeteranganCase, setUpdateKeteranganCase] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);
  const [isUpdatingModal, setIsUpdatingModal] = useState(false);

  // 1. Muat seluruh baris database existing dari ${API_URL}?action=GET_ALL
  const loadAllRecords = useCallback(async () => {
    setIsLoadingData(true);
    setApiError(null);
    try {
      const data = await fetchAllRefundsFromApi();
      setRecords(data);
    } catch (err) {
      setApiError(
        err instanceof Error
          ? err.message
          : 'Gagal memuat data dari Google Apps Script API.'
      );
    } finally {
      setIsLoadingData(false);
    }
  }, []);

  useEffect(() => {
    void loadAllRecords();
  }, [loadAllRecords]);

  const canCreate = activeRole === 'ALL' || activeRole === 'CS';

  const openWorkflowModal = (record: RefundRecord) => {
    setSelectedAcctId(record.ACCT_ID);
    setUpdateStatus(record.STATUS);
    setUpdateCode(record.CODE || 'SLA-TECH');
    setUpdatePic(record.PIC || record.PIC_SAAT_INI || 'CS');
    setUpdateKeteranganCc(record.KETERANGAN_CC ?? '');
    setUpdateKeteranganCase(record.KETERANGAN_CASE ?? '');
    setModalError(null);
  };

  const closeWorkflowModal = () => {
    setSelectedAcctId(null);
    setModalError(null);
  };

  const handleStatusSelectChange = (nextStatus: RefundStatus) => {
    setUpdateStatus(nextStatus);
    if (nextStatus === 'VER') {
      setUpdatePic('TEKNIS');
    } else if (nextStatus === 'APP' || nextStatus === 'PAID') {
      setUpdatePic('FINANCE');
    }
  };

  // Perhitungan Ringkasan KPI
  const kpis = useMemo(() => {
    const totalCount = records.length;
    const totalAmount = records.reduce((acc, r) => acc + (r.NOMINAL ?? 0), 0);

    const reqCount = records.filter((r) => r.STATUS === 'REQ').length;
    const verCount = records.filter((r) => r.STATUS === 'VER').length;
    const appCount = records.filter((r) => r.STATUS === 'APP').length;
    const inProgressCount = reqCount + verCount + appCount;

    const paidRecords = records.filter((r) => r.STATUS === 'PAID');
    const paidCount = paidRecords.length;
    const paidAmount = paidRecords.reduce((acc, r) => acc + (r.NOMINAL ?? 0), 0);
    const rejCount = records.filter((r) => r.STATUS === 'REJ').length;

    const reasonCounts: Record<string, number> = {};
    let totalCoded = 0;
    const nonReqRecords = records.filter((r) => r.STATUS !== 'REQ');
    const sourceForTop = nonReqRecords.length > 0 ? nonReqRecords : records;

    for (const r of sourceForTop) {
      if (r.CODE) {
        reasonCounts[r.CODE] = (reasonCounts[r.CODE] ?? 0) + 1;
        totalCoded += 1;
      }
    }

    let topReason: {
      code: string;
      label: string;
      count: number;
      pct: number;
    } | null = null;

    for (const [code, count] of Object.entries(reasonCounts)) {
      if (!topReason || count > topReason.count) {
        const knownLabel =
          REASON_CODES[code as ReasonCode]?.label ?? code;
        topReason = {
          code,
          label: knownLabel,
          count,
          pct: totalCoded > 0 ? Math.round((count / totalCoded) * 100) : 0,
        };
      }
    }

    return {
      totalCount,
      totalAmount,
      inProgressCount,
      reqCount,
      verCount,
      appCount,
      paidCount,
      paidAmount,
      rejCount,
      totalCoded,
      isFromVerified: nonReqRecords.length > 0,
      topReason,
    };
  }, [records]);

  const statusCounts = useMemo(() => {
    return {
      ALL: records.length,
      REQ: records.filter((r) => r.STATUS === 'REQ').length,
      VER: records.filter((r) => r.STATUS === 'VER').length,
      APP: records.filter((r) => r.STATUS === 'APP').length,
      PAID: records.filter((r) => r.STATUS === 'PAID').length,
      REJ: records.filter((r) => r.STATUS === 'REJ').length,
    };
  }, [records]);

  const typeCounts = useMemo(() => {
    return {
      ALL: records.length,
      NC: records.filter((r) => r.CUSTOMER_TYPE === 'NC').length,
      'TR-09': records.filter((r) => r.CUSTOMER_TYPE === 'TR-09').length,
      BPPD: records.filter((r) => r.CUSTOMER_TYPE === 'BPPD').length,
    };
  }, [records]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((rec) => {
      if (statusFilter !== 'ALL' && rec.STATUS !== statusFilter) {
        return false;
      }
      if (typeFilter !== 'ALL' && rec.CUSTOMER_TYPE !== typeFilter) {
        return false;
      }
      if (!q) return true;
      return (
        rec.NO.toLowerCase().includes(q) ||
        rec.CUSTOMER_TYPE.toLowerCase().includes(q) ||
        rec.ACCT_ID.toLowerCase().includes(q) ||
        rec.CASE_ID.toLowerCase().includes(q) ||
        rec.NAMA_PLG.toLowerCase().includes(q) ||
        rec.NO_TLP.toLowerCase().includes(q) ||
        rec.ALAMAT.toLowerCase().includes(q) ||
        rec.PERUMAHAN.toLowerCase().includes(q) ||
        rec.KECAMATAN.toLowerCase().includes(q) ||
        rec.KPP.toLowerCase().includes(q) ||
        rec.NAMA_CASE.toLowerCase().includes(q) ||
        rec.CONTACT_CLASS.toLowerCase().includes(q) ||
        rec.CONTACT_TYPE.toLowerCase().includes(q) ||
        rec.INPUTER.toLowerCase().includes(q) ||
        rec.CODE.toLowerCase().includes(q) ||
        rec.PIC.toLowerCase().includes(q) ||
        rec.KETERANGAN_CC.toLowerCase().includes(q) ||
        rec.KETERANGAN_CASE.toLowerCase().includes(q)
      );
    });
  }, [records, statusFilter, typeFilter, searchQuery]);

  const createPayloadPreview = useMemo<CreateRefundPayload>(() => {
    const parsedNom = Number(nominalInput);
    const base: CreateRefundPayload = {
      ACCT_ID: acctId.trim().toUpperCase(),
      CASE_ID: caseId.trim().toUpperCase(),
      NAMA_PLG: namaPlg.trim(),
      NO_TLP: noTlp.trim(),
      ALAMAT: alamat.trim(),
      PERUMAHAN: perumahan.trim(),
      KECAMATAN: kecamatan.trim(),
      KPP: kpp.trim(),
      CUSTOMER_TYPE: customerType,
      CONTACT_METHOD: contactMethod,
      INPUTER: inputer.trim(),
      CODE: claimCode,
      KETERANGAN: keterangan.trim(),
    };
    if (nominalInput.trim() && Number.isFinite(parsedNom) && parsedNom > 0) {
      base.NOMINAL = Math.round(parsedNom);
    }
    return base;
  }, [
    acctId,
    caseId,
    namaPlg,
    noTlp,
    alamat,
    perumahan,
    kecamatan,
    kpp,
    customerType,
    contactMethod,
    inputer,
    claimCode,
    keterangan,
    nominalInput,
  ]);

  const updatePayloadPreview = useMemo<UpdateRefundPayload | null>(() => {
    if (!selectedRecord) return null;
    return {
      ACCT_ID: selectedRecord.ACCT_ID,
      STATUS: updateStatus,
      CODE: updateCode.trim() || 'SLA-TECH',
      PIC: updatePic,
      KETERANGAN_CC: updateKeteranganCc.trim(),
      KETERANGAN_CASE: updateKeteranganCase.trim(),
    };
  }, [
    selectedRecord,
    updateStatus,
    updateCode,
    updatePic,
    updateKeteranganCc,
    updateKeteranganCase,
  ]);

  // 2. POST CREATE -> Reload GET_ALL
  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const cleanAcctId = acctId.trim().toUpperCase();
    const cleanCaseId = caseId.trim().toUpperCase();
    const cleanNama = namaPlg.trim();
    const cleanTlp = noTlp.trim();
    const cleanAlamat = alamat.trim();
    const cleanContact = contactMethod.trim();
    const cleanInputer = inputer.trim();

    if (
      cleanAcctId.length < BLUEPRINT_LIMITS.ACCT_ID_MIN ||
      cleanAcctId.length > BLUEPRINT_LIMITS.ACCT_ID_MAX
    ) {
      setFormError('ACCT_ID wajib diisi (4–40 karakter).');
      return;
    }
    if (records.some((r) => r.ACCT_ID.trim().toUpperCase() === cleanAcctId)) {
      setFormError(`ACCT_ID ${cleanAcctId} sudah terdaftar di database.`);
      return;
    }
    if (
      cleanCaseId.length < BLUEPRINT_LIMITS.CASE_ID_MIN ||
      cleanCaseId.length > BLUEPRINT_LIMITS.CASE_ID_MAX
    ) {
      setFormError('CASE_ID wajib diisi (4–40 karakter).');
      return;
    }
    if (
      cleanNama.length < BLUEPRINT_LIMITS.NAMA_PLG_MIN ||
      cleanNama.length > BLUEPRINT_LIMITS.NAMA_PLG_MAX
    ) {
      setFormError('NAMA_PLG wajib diisi (2–120 karakter).');
      return;
    }
    if (
      getLastFourDigits(cleanTlp).length < BLUEPRINT_LIMITS.NO_TLP_MIN ||
      cleanTlp.length > BLUEPRINT_LIMITS.NO_TLP_MAX
    ) {
      setFormError(
        'NO_TLP minimal berisi 4 digit angka dan maksimal 24 karakter.'
      );
      return;
    }
    if (
      cleanAlamat.length < BLUEPRINT_LIMITS.ALAMAT_MIN ||
      cleanAlamat.length > BLUEPRINT_LIMITS.ALAMAT_MAX
    ) {
      setFormError('ALAMAT wajib diisi (2–300 karakter).');
      return;
    }
    if (!cleanContact) {
      setFormError('CONTACT_METHOD wajib diisi.');
      return;
    }
    if (!cleanInputer) {
      setFormError('INPUTER wajib diisi.');
      return;
    }

    let parsedNominal: number | undefined;
    if (nominalInput.trim()) {
      const val = Number(nominalInput);
      if (
        !Number.isFinite(val) ||
        val < 0 ||
        val > BLUEPRINT_LIMITS.MAX_AMOUNT_IDR
      ) {
        setFormError(
          'NOMINAL (IDR) harus antara Rp 0 hingga Rp 1.000.000.000.'
        );
        return;
      }
      parsedNominal = Math.round(val);
    }

    setFormError(null);
    setIsSubmitting(true);

    try {
      await createRefundInApi({
        ACCT_ID: cleanAcctId,
        CASE_ID: cleanCaseId,
        NAMA_PLG: cleanNama,
        NO_TLP: cleanTlp,
        ALAMAT: cleanAlamat,
        PERUMAHAN: perumahan.trim(),
        KECAMATAN: kecamatan.trim(),
        KPP: kpp.trim(),
        CUSTOMER_TYPE: customerType,
        CONTACT_METHOD: cleanContact,
        INPUTER: cleanInputer,
        CODE: claimCode,
        KETERANGAN: keterangan.trim(),
        ...(typeof parsedNominal === 'number'
          ? { NOMINAL: parsedNominal }
          : {}),
      });

      setAcctId('');
      setCaseId('');
      setNamaPlg('');
      setNoTlp('');
      setAlamat('');
      setPerumahan('');
      setKecamatan('');
      setKpp('');
      setCustomerType('NC');
      setContactMethod(CONTACT_METHODS[0]);
      setClaimCode('SLA-TECH');
      setKeterangan('');
      setNominalInput('');
      onToggleForm(false);

      await loadAllRecords();
      onNotify(
        `Pengajuan ${cleanAcctId} (${customerType}) berhasil disimpan ke server.`
      );
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'Gagal mengirim pengajuan baru ke server.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  // 3. POST UPDATE -> Reload GET_ALL
  const handleUpdateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRecord) return;

    const cleanKeteranganCc = updateKeteranganCc.trim();
    const cleanKeteranganCase = updateKeteranganCase.trim();

    if (
      (updateStatus === 'VER' ||
        updateStatus === 'APP' ||
        updateStatus === 'PAID' ||
        updateStatus === 'REJ') &&
      cleanKeteranganCase.length < BLUEPRINT_LIMITS.KETERANGAN_CASE_MIN
    ) {
      setModalError(
        'KETERANGAN_CASE (No. BA Teknis / No. Voucher Finance / Alasan Penolakan) wajib minimal 3 karakter untuk status VER, APP, PAID, atau REJ.'
      );
      return;
    }

    setModalError(null);
    setIsUpdatingModal(true);

    try {
      const payload: UpdateRefundPayload = {
        ACCT_ID: selectedRecord.ACCT_ID,
        STATUS: updateStatus,
        CODE: updateCode.trim() || 'SLA-TECH',
        PIC: updatePic,
        KETERANGAN_CC: cleanKeteranganCc,
        KETERANGAN_CASE: cleanKeteranganCase,
      };

      await updateRefundInApi(payload);
      await loadAllRecords();
      onNotify(
        `Progres ${selectedRecord.ACCT_ID} diperbarui (STATUS: ${updateStatus} · PIC: ${updatePic}).`
      );
      closeWorkflowModal();
    } catch (err) {
      setModalError(
        err instanceof Error
          ? err.message
          : 'Gagal mengirim pembaruan progres ke server.'
      );
    } finally {
      setIsUpdatingModal(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Header Konsol & Pengalih Peran Tim */}
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
        <div>
          <p className="text-xs font-medium tracking-wide text-sky-700">
            Konsol Operasional PIC Internal · Real-Time Google Apps Script API
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
            Registri &amp; Alur Kerja Refund (NC / TR-09 / BPPD)
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Pengalih Peran Tim */}
          <div
            role="group"
            aria-label="Peran tim aktif"
            className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-1"
          >
            {(
              [
                { id: 'ALL', label: 'Semua Tim' },
                { id: 'CS', label: 'CS' },
                { id: 'TEKNIS', label: 'TEKNIS' },
                { id: 'FINANCE', label: 'FINANCE' },
              ] as { id: InternalTeamRole; label: string }[]
            ).map((role) => (
              <button
                key={role.id}
                type="button"
                onClick={() => setActiveRole(role.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeRole === role.id
                    ? 'bg-sky-700 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {role.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={isLoadingData}
            onClick={() => void loadAllRecords()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:border-sky-600 hover:text-sky-800 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isLoadingData ? 'animate-spin text-sky-700' : ''}`}
              aria-hidden="true"
            />
            <span>{isLoadingData ? 'Memuat...' : 'Muat Ulang'}</span>
          </button>

          <button
            type="button"
            onClick={() => setIsSheetsPanelOpen(!isSheetsPanelOpen)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isSheetsPanelOpen
                ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                : 'border-slate-300 bg-white text-slate-700 hover:border-emerald-600 hover:text-emerald-800'
            }`}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Google Sheets</span>
          </button>

          <button
            type="button"
            disabled={!canCreate}
            onClick={() => onToggleForm(!isFormOpen)}
            title={
              !canCreate
                ? 'Pilih peran Semua Tim atau CS untuk mendaftarkan pengajuan baru'
                : undefined
            }
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              canCreate
                ? 'bg-sky-700 text-white hover:bg-sky-800 cursor-pointer'
                : 'cursor-not-allowed bg-slate-200 text-slate-500'
            }`}
          >
            {isFormOpen ? (
              <>
                <X className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Tutup Form CREATE</span>
              </>
            ) : (
              <>
                <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Registrasi Baru (CREATE)</span>
              </>
            )}
          </button>
        </div>
      </div>

      {apiError && (
        <div
          role="alert"
          className="mt-5 flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-800"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle
              className="mt-0.5 h-4 w-4 shrink-0 text-red-700"
              aria-hidden="true"
            />
            <span className="break-words">{apiError}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadAllRecords()}
            className="shrink-0 rounded-md border border-red-300 bg-white px-3 py-1 font-medium text-red-800 hover:bg-red-100 cursor-pointer"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {/* Panel Integrasi Google Sheets (Opsional via Drive OAuth) */}
      {isSheetsPanelOpen && (
        <GoogleSheetsPanel
          records={records}
          canCreate={canCreate}
          onImported={loadAllRecords}
          onNotify={onNotify}
          onClose={() => setIsSheetsPanelOpen(false)}
        />
      )}

      {/* Ringkasan Awal: 4 Kartu KPI */}
      <section
        aria-label="Ringkasan operasional refund"
        className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Total Pengajuan</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {isLoadingData ? '—' : kpis.totalCount}
          </p>
          <p className="mt-1.5 text-xs text-slate-600 tabular-nums">
            {kpis.totalAmount > 0
              ? `${formatCurrency(kpis.totalAmount)} nominal tercatat`
              : 'Data langsung dari spreadsheet'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Dalam Proses</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-sky-800 tabular-nums">
            {isLoadingData ? '—' : kpis.inProgressCount}
          </p>
          <p className="mt-1.5 text-xs text-slate-600 tabular-nums">
            {kpis.reqCount} REQ · {kpis.verCount} VER · {kpis.appCount} APP
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Selesai / Dibayar</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-emerald-700 tabular-nums">
            {isLoadingData ? '—' : kpis.paidCount}
          </p>
          <p className="mt-1.5 text-xs text-slate-600 tabular-nums">
            {kpis.paidAmount > 0
              ? `${formatCurrency(kpis.paidAmount)} dicairkan`
              : `${kpis.paidCount} kasus selesai`}
            {kpis.rejCount > 0 ? ` · ${kpis.rejCount} ditolak` : ''}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">
            Alasan Terbanyak ({kpis.isFromVerified ? 'Terverifikasi' : 'Klaim'})
          </p>
          {kpis.topReason ? (
            <>
              <p className="mt-2 font-mono text-xl font-semibold text-slate-900">
                {kpis.topReason.code}
              </p>
              <p className="mt-1.5 truncate text-xs text-slate-600">
                {kpis.topReason.label} ·{' '}
                <span className="font-mono tabular-nums">
                  {kpis.topReason.count}/{kpis.totalCoded} ({kpis.topReason.pct}
                  %)
                </span>
              </p>
            </>
          ) : (
            <>
              <p className="mt-2 text-base font-semibold text-slate-400">
                {isLoadingData ? 'Memuat...' : 'Belum Ada Data'}
              </p>
              <p className="mt-1.5 text-xs text-slate-500">
                {isLoadingData
                  ? 'Menghitung distribusi kode alasan'
                  : 'Belum ada pengajuan tercatat'}
              </p>
            </>
          )}
        </div>
      </section>

      {/* Form Registrasi Baru (CREATE) */}
      {isFormOpen && (
        <section
          aria-label="Form Registrasi Baru (CREATE)"
          className="mt-6 rounded-xl border border-sky-200 bg-white p-6"
        >
          <div className="flex flex-col justify-between gap-2 border-b border-slate-100 pb-4 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Form Registrasi Baru (CREATE)
              </h2>
              <p className="text-xs text-slate-500">
                Mengirim payload{' '}
                <span className="font-mono">
                  {`{ action: "CREATE", data: { ... } }`}
                </span>{' '}
                ke Google Apps Script Web App API dan memuat ulang tabel.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onToggleForm(false)}
              className="self-start text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
            >
              Batal
            </button>
          </div>

          <form onSubmit={handleCreateSubmit} className="mt-5 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label
                  htmlFor="create-customer-type"
                  className="block text-xs font-medium text-slate-700"
                >
                  <span className="font-mono font-semibold">CUSTOMER_TYPE</span>
                </label>
                <select
                  id="create-customer-type"
                  value={customerType}
                  onChange={(e) =>
                    setCustomerType(e.target.value as CustomerType)
                  }
                  className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                >
                  {CUSTOMER_TYPES.map((opt) => (
                    <option key={opt.code} value={opt.code}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="create-acct-id"
                  className="block text-xs font-medium text-slate-700"
                >
                  <span className="font-mono font-semibold">ACCT_ID</span> (No. Akun/Registrasi)
                </label>
                <input
                  id="create-acct-id"
                  type="text"
                  required
                  maxLength={BLUEPRINT_LIMITS.ACCT_ID_MAX}
                  value={acctId}
                  onChange={(e) => setAcctId(e.target.value)}
                  placeholder={CUSTOMER_TYPE_OPTIONS[customerType].example}
                  className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                />
              </div>

              <div>
                <label
                  htmlFor="create-case-id"
                  className="block text-xs font-medium text-slate-700"
                >
                  <span className="font-mono font-semibold">CASE_ID</span> (ID Tiket/Kasus)
                </label>
                <input
                  id="create-case-id"
                  type="text"
                  required
                  maxLength={BLUEPRINT_LIMITS.CASE_ID_MAX}
                  value={caseId}
                  onChange={(e) => setCaseId(e.target.value)}
                  placeholder="CS-TKT-10520"
                  className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                />
              </div>

              <div>
                <label
                  htmlFor="create-code"
                  className="block text-xs font-medium text-slate-700"
                >
                  <span className="font-mono font-semibold">CODE</span> (Kode Alasan)
                </label>
                <select
                  id="create-code"
                  value={claimCode}
                  onChange={(e) => setClaimCode(e.target.value as ReasonCode)}
                  className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                >
                  {REASON_OPTIONS.map((opt) => (
                    <option key={opt.code} value={opt.code}>
                      {opt.code} — {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="create-nama-plg"
                  className="block text-xs font-medium text-slate-700"
                >
                  <span className="font-mono font-semibold">NAMA_PLG</span>
                </label>
                <input
                  id="create-nama-plg"
                  type="text"
                  required
                  maxLength={BLUEPRINT_LIMITS.NAMA_PLG_MAX}
                  value={namaPlg}
                  onChange={(e) => setNamaPlg(e.target.value)}
                  placeholder="Nama lengkap pelanggan"
                  className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                />
              </div>

              <div>
                <label
                  htmlFor="create-no-tlp"
                  className="block text-xs font-medium text-slate-700"
                >
                  <span className="font-mono font-semibold">NO_TLP</span>
                </label>
                <input
                  id="create-no-tlp"
                  type="tel"
                  required
                  maxLength={BLUEPRINT_LIMITS.NO_TLP_MAX}
                  value={noTlp}
                  onChange={(e) => setNoTlp(e.target.value)}
                  placeholder="0812-8840-4921"
                  className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                />
              </div>

              <div>
                <label
                  htmlFor="create-contact-method"
                  className="block text-xs font-medium text-slate-700"
                >
                  <span className="font-mono font-semibold">CONTACT_METHOD</span>
                </label>
                <select
                  id="create-contact-method"
                  value={contactMethod}
                  onChange={(e) => setContactMethod(e.target.value)}
                  className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                >
                  {CONTACT_METHODS.map((method) => (
                    <option key={method} value={method}>
                      {method}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="create-inputer"
                  className="block text-xs font-medium text-slate-700"
                >
                  <span className="font-mono font-semibold">INPUTER</span>
                </label>
                <input
                  id="create-inputer"
                  type="text"
                  required
                  maxLength={BLUEPRINT_LIMITS.INPUTER_MAX}
                  value={inputer}
                  onChange={(e) => setInputer(e.target.value)}
                  placeholder="Nama petugas CS"
                  className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="create-alamat"
                  className="block text-xs font-medium text-slate-700"
                >
                  <span className="font-mono font-semibold">ALAMAT</span>
                </label>
                <input
                  id="create-alamat"
                  type="text"
                  required
                  maxLength={BLUEPRINT_LIMITS.ALAMAT_MAX}
                  value={alamat}
                  onChange={(e) => setAlamat(e.target.value)}
                  placeholder="Jl. Kemang Selatan VIII No. 14"
                  className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                />
              </div>

              <div>
                <label
                  htmlFor="create-perumahan"
                  className="block text-xs font-medium text-slate-700"
                >
                  <span className="font-mono font-semibold">PERUMAHAN</span>
                </label>
                <input
                  id="create-perumahan"
                  type="text"
                  maxLength={BLUEPRINT_LIMITS.PERUMAHAN_MAX}
                  value={perumahan}
                  onChange={(e) => setPerumahan(e.target.value)}
                  placeholder="Nama perumahan / klaster"
                  className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                />
              </div>

              <div>
                <label
                  htmlFor="create-kecamatan"
                  className="block text-xs font-medium text-slate-700"
                >
                  <span className="font-mono font-semibold">KECAMATAN</span>
                </label>
                <input
                  id="create-kecamatan"
                  type="text"
                  maxLength={BLUEPRINT_LIMITS.KECAMATAN_MAX}
                  value={kecamatan}
                  onChange={(e) => setKecamatan(e.target.value)}
                  placeholder="Nama kecamatan"
                  className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                />
              </div>

              <div>
                <label
                  htmlFor="create-kpp"
                  className="block text-xs font-medium text-slate-700"
                >
                  <span className="font-mono font-semibold">KPP</span>
                </label>
                <input
                  id="create-kpp"
                  type="text"
                  maxLength={BLUEPRINT_LIMITS.KPP_MAX}
                  value={kpp}
                  onChange={(e) => setKpp(e.target.value)}
                  placeholder="cth. KPP-SELATAN"
                  className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                />
              </div>

              <div>
                <label
                  htmlFor="create-nominal"
                  className="block text-xs font-medium text-slate-700"
                >
                  <span className="font-mono font-semibold">NOMINAL</span> (IDR, Opsional)
                </label>
                <input
                  id="create-nominal"
                  type="number"
                  min="0"
                  max={BLUEPRINT_LIMITS.MAX_AMOUNT_IDR}
                  step="1000"
                  value={nominalInput}
                  onChange={(e) => setNominalInput(e.target.value)}
                  placeholder="1750000"
                  className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="create-keterangan"
                  className="block text-xs font-medium text-slate-700"
                >
                  <span className="font-mono font-semibold">KETERANGAN</span>
                </label>
                <textarea
                  id="create-keterangan"
                  rows={2}
                  maxLength={BLUEPRINT_LIMITS.KETERANGAN_MAX}
                  value={keterangan}
                  onChange={(e) => setKeterangan(e.target.value)}
                  placeholder="Kronologi klaim pelanggan dan kelengkapan dokumen pengajuan..."
                  className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                />
              </div>
            </div>

            <details className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
              <summary className="flex cursor-pointer items-center gap-1.5 font-medium text-slate-700">
                <Code2 className="h-3.5 w-3.5 text-sky-700" aria-hidden="true" />
                <span>Pratinjau Payload JSON (CREATE)</span>
              </summary>
              <pre className="mt-2 overflow-x-auto font-mono text-[11px] leading-relaxed text-slate-700">
                {JSON.stringify(
                  { action: 'CREATE', data: createPayloadPreview },
                  null,
                  2
                )}
              </pre>
            </details>

            {formError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800"
              >
                <AlertCircle
                  className="h-4 w-4 shrink-0 text-red-700"
                  aria-hidden="true"
                />
                <span>{formError}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => onToggleForm(false)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="inline-flex items-center gap-2 rounded-lg bg-sky-700 px-4 py-2 text-xs font-medium text-white hover:bg-sky-800 disabled:opacity-60 cursor-pointer"
              >
                {isSubmitting ? (
                  <>
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                    <span>Mengirim ke Server...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2
                      className="h-4 w-4 shrink-0"
                      aria-hidden="true"
                    />
                    <span>Daftarkan Pengajuan (CREATE)</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Database Master & Tabel Pembaruan Progres */}
      <section className="mt-6 rounded-xl border border-slate-200 bg-white">
        {/* Toolbar Tabel: Filter Kode, Filter Status & Pencarian Cepat */}
        <div className="flex flex-col gap-4 border-b border-slate-200 p-5">
          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 inline-flex items-center gap-1 text-xs font-medium text-slate-500">
                <Filter className="h-3.5 w-3.5" aria-hidden="true" />
                STATUS:
              </span>
              {(
                ['ALL', 'REQ', 'VER', 'APP', 'PAID', 'REJ'] as (
                  | 'ALL'
                  | RefundStatus
                )[]
              ).map((st) => {
                const isActive = statusFilter === st;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isActive
                        ? 'bg-sky-700 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                    }`}
                  >
                    {st === 'ALL' ? 'Semua' : st}{' '}
                    <span
                      className={`ml-0.5 font-mono tabular-nums ${
                        isActive ? 'text-sky-100' : 'text-slate-400'
                      }`}
                    >
                      {statusCounts[st]}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="relative w-full lg:w-96">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari ACCT_ID, CASE_ID, NAMA_PLG, KPP, NAMA_CASE..."
                aria-label="Cari pengajuan pengembalian dana"
                className="block w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs font-medium text-slate-500">
                CUSTOMER_TYPE:
              </span>
              {(['ALL', 'NC', 'TR-09', 'BPPD'] as ('ALL' | CustomerType)[]).map(
                (code) => {
                  const isActive = typeFilter === code;
                  return (
                    <button
                      key={code}
                      type="button"
                      onClick={() => setTypeFilter(code)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isActive
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                      }`}
                    >
                      <span className={code === 'ALL' ? '' : 'font-mono'}>
                        {code === 'ALL' ? 'Semua Tipe' : code}
                      </span>{' '}
                      <span
                        className={`ml-0.5 font-mono tabular-nums ${
                          isActive ? 'text-slate-300' : 'text-slate-400'
                        }`}
                      >
                        {typeCounts[code]}
                      </span>
                    </button>
                  );
                }
              )}
            </div>

            {isLoadingData && (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-700">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>Mengambil data terbaru dari server...</span>
              </span>
            )}
          </div>
        </div>

        {/* Tabel Data */}
        {isLoadingData && records.length === 0 ? (
          <div className="space-y-3 p-8 text-center">
            <Loader2
              className="mx-auto h-7 w-7 animate-spin text-sky-700"
              aria-hidden="true"
            />
            <p className="text-sm font-medium text-slate-700">
              Memuat seluruh baris database dari server...
            </p>
            <div className="mx-auto mt-4 max-w-2xl space-y-2.5">
              <div className="h-9 w-full animate-pulse rounded-lg bg-slate-100" />
              <div className="h-9 w-full animate-pulse rounded-lg bg-slate-100" />
              <div className="h-9 w-full animate-pulse rounded-lg bg-slate-100" />
            </div>
          </div>
        ) : records.length === 0 ? (
          <div className="p-12 text-center">
            <Database
              className="mx-auto h-8 w-8 text-slate-400"
              aria-hidden="true"
            />
            <p className="mt-3 text-sm font-semibold text-slate-900">
              Belum Ada Data di Database
            </p>
            <p className="mx-auto mt-1 max-w-md text-xs text-slate-500">
              Server tidak mengembalikan baris data. Anda dapat mendaftarkan
              pengajuan baru melalui Form CREATE atau memuat ulang data.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
              {canCreate && (
                <button
                  type="button"
                  onClick={() => onToggleForm(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-700 px-4 py-2 text-xs font-medium text-white hover:bg-sky-800 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Buat Pengajuan Pertama</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void loadAllRecords()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:border-sky-600 hover:text-sky-800 cursor-pointer"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Muat Ulang Data</span>
              </button>
            </div>
          </div>
        ) : filteredRecords.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-sm font-semibold text-slate-900">
              Tidak ada pengajuan yang sesuai dengan filter saat ini
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Coba hapus kata kunci pencarian atau pilih filter Semua.
            </p>
            <button
              type="button"
              onClick={() => {
                setStatusFilter('ALL');
                setTypeFilter('ALL');
                setSearchQuery('');
              }}
              className="mt-4 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Atur Ulang Filter
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="py-3 pl-5 pr-3 font-semibold whitespace-nowrap">
                    NO · ACCT_ID / CASE_ID
                  </th>
                  <th className="px-3 py-3 font-semibold whitespace-nowrap">
                    NAMA_PLG &amp; NO_TLP
                  </th>
                  <th className="px-3 py-3 font-semibold whitespace-nowrap">
                    Wilayah (PERUMAHAN / KECAMATAN / KPP)
                  </th>
                  <th className="px-3 py-3 font-semibold whitespace-nowrap">
                    NAMA_CASE &amp; CONTACT
                  </th>
                  <th className="px-3 py-3 font-semibold whitespace-nowrap">
                    CODE &amp; PIC
                  </th>
                  <th className="px-3 py-3 font-semibold whitespace-nowrap">
                    KETERANGAN_CASE
                  </th>
                  <th className="px-3 py-3 font-semibold whitespace-nowrap">
                    STATUS
                  </th>
                  <th className="px-3 py-3 font-semibold whitespace-nowrap">
                    TGL_CASE / TARGET_SLA / SLA
                  </th>
                  <th className="py-3 pl-3 pr-5 text-right font-semibold whitespace-nowrap">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRecords.map((rec, idx) => (
                  <tr
                    key={`${rec.ACCT_ID}-${rec.CASE_ID}-${idx}`}
                    className="transition-colors hover:bg-slate-50/80"
                  >
                    <td className="py-3.5 pl-5 pr-3 align-top">
                      <div className="flex items-center gap-1.5 whitespace-nowrap">
                        <span className="font-mono text-[11px] text-slate-400">
                          #{rec.NO}
                        </span>
                        <span className="font-mono text-[11px] font-semibold text-sky-800">
                          {rec.CUSTOMER_TYPE}
                        </span>
                        <span className="text-slate-300" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-mono font-semibold text-slate-900">
                          {rec.ACCT_ID}
                        </span>
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                        {rec.CASE_ID || '—'}
                      </div>
                    </td>

                    <td className="px-3 py-3.5 align-top">
                      <div className="font-medium text-slate-900 whitespace-nowrap">
                        {rec.NAMA_PLG || '—'}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                        {rec.NO_TLP || '—'}
                      </div>
                      <div
                        className="mt-0.5 max-w-[180px] truncate text-[11px] text-slate-500"
                        title={rec.ALAMAT}
                      >
                        {rec.ALAMAT || '—'}
                      </div>
                    </td>

                    <td className="px-3 py-3.5 align-top">
                      <div className="text-slate-800 whitespace-nowrap">
                        {rec.PERUMAHAN || '—'}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500 whitespace-nowrap">
                        {[rec.KECAMATAN, rec.KPP].filter(Boolean).join(' · ') ||
                          '—'}
                      </div>
                    </td>

                    <td className="px-3 py-3.5 align-top">
                      <div
                        className="max-w-[160px] truncate font-medium text-slate-800"
                        title={rec.NAMA_CASE}
                      >
                        {rec.NAMA_CASE || '—'}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500 whitespace-nowrap">
                        {[rec.CONTACT_CLASS, rec.CONTACT_TYPE]
                          .filter(Boolean)
                          .join(' · ') || '—'}
                      </div>
                    </td>

                    <td className="px-3 py-3.5 align-top">
                      <div className="font-mono font-semibold text-slate-800 whitespace-nowrap">
                        {rec.CODE || '—'}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] font-medium text-sky-800 whitespace-nowrap">
                        PIC: {rec.PIC}
                      </div>
                    </td>

                    <td className="px-3 py-3.5 align-top font-mono text-[11px] text-slate-700">
                      <div
                        className="max-w-[170px] truncate"
                        title={rec.KETERANGAN_CASE}
                      >
                        {rec.KETERANGAN_CASE || (
                          <span className="text-slate-400">—</span>
                        )}
                      </div>
                      <div className="mt-0.5 font-sans text-[11px] text-slate-500 whitespace-nowrap">
                        Inputer: {rec.INPUTER || '—'}
                      </div>
                    </td>

                    <td className="px-3 py-3.5 align-top">
                      <StatusIndicator status={rec.STATUS} variant="compact" />
                    </td>

                    <td className="px-3 py-3.5 align-top tabular-nums">
                      <div className="font-mono text-slate-900 whitespace-nowrap">
                        {rec.TANGGAL_CASE
                          ? formatSheetDate(rec.TANGGAL_CASE)
                          : '—'}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500 whitespace-nowrap">
                        Target:{' '}
                        <span className="font-mono text-slate-700">
                          {rec.TARGET_SLA
                            ? formatSheetDate(rec.TARGET_SLA)
                            : '—'}
                        </span>
                      </div>
                      {(rec.SLA_Complete || rec.SLA_PROSEDUR) && (
                        <div className="mt-0.5 text-[11px] text-slate-500 whitespace-nowrap">
                          SLA:{' '}
                          <span className="font-mono text-slate-700">
                            {rec.SLA_Complete || rec.SLA_PROSEDUR}
                          </span>
                        </div>
                      )}
                    </td>

                    <td className="py-3.5 pl-3 pr-5 text-right align-top">
                      <button
                        type="button"
                        onClick={() => openWorkflowModal(rec)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-sky-600 hover:text-sky-800 whitespace-nowrap cursor-pointer"
                      >
                        <span>Update</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Modal Form Update Progress (UPDATE) & Detail 27 Kolom */}
      {selectedRecord && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="workflow-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
        >
          <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-slate-200 bg-white px-6 py-4">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span className="font-mono">NO #{selectedRecord.NO}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono font-semibold text-sky-800">
                    {selectedRecord.CUSTOMER_TYPE}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {selectedRecord.ACCT_ID}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">
                    {selectedRecord.CASE_ID || '—'}
                  </span>
                </div>
                <h2
                  id="workflow-modal-title"
                  className="mt-1 text-lg font-semibold text-slate-900"
                >
                  {selectedRecord.NAMA_PLG || selectedRecord.ACCT_ID} — Update
                  Progress (UPDATE)
                </h2>
              </div>

              <div className="flex items-center gap-3">
                <StatusIndicator
                  status={selectedRecord.STATUS}
                  variant="compact"
                />
                <button
                  type="button"
                  onClick={closeWorkflowModal}
                  aria-label="Tutup modal"
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="space-y-6 p-6">
              {/* Ringkasan Lengkap Kolom Database Existing */}
              <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
                <div className="space-y-1 text-xs text-slate-600">
                  <p className="font-semibold text-slate-800">
                    Data Pelanggan &amp; Kasus
                  </p>
                  <p>
                    <span className="font-mono text-slate-500">NO_TLP:</span>{' '}
                    <span className="font-mono text-slate-900">
                      {selectedRecord.NO_TLP || '—'}
                    </span>
                  </p>
                  <p>
                    <span className="font-mono text-slate-500">ALAMAT:</span>{' '}
                    <span className="text-slate-900">
                      {selectedRecord.ALAMAT || '—'}
                    </span>
                  </p>
                  <p>
                    <span className="font-mono text-slate-500">
                      PERUMAHAN / KECAMATAN / KPP:
                    </span>{' '}
                    <span className="text-slate-900">
                      {[
                        selectedRecord.PERUMAHAN,
                        selectedRecord.KECAMATAN,
                        selectedRecord.KPP,
                      ]
                        .filter(Boolean)
                        .join(' · ') || '—'}
                    </span>
                  </p>
                  <p>
                    <span className="font-mono text-slate-500">
                      NAMA_CASE / CONTACT_CLASS / CONTACT_TYPE:
                    </span>{' '}
                    <span className="text-slate-900">
                      {[
                        selectedRecord.NAMA_CASE,
                        selectedRecord.CONTACT_CLASS,
                        selectedRecord.CONTACT_TYPE,
                      ]
                        .filter(Boolean)
                        .join(' · ') || '—'}
                    </span>
                  </p>
                  <p>
                    <span className="font-mono text-slate-500">INPUTER:</span>{' '}
                    <span className="text-slate-900">
                      {selectedRecord.INPUTER || '—'}
                    </span>
                  </p>
                  <p className="pt-1 leading-relaxed text-slate-700">
                    <span className="font-mono font-semibold text-slate-800">
                      KETERANGAN:{' '}
                    </span>
                    {selectedRecord.KETERANGAN || '—'}
                  </p>
                </div>

                <div>
                  <p className="text-xs font-semibold text-slate-800">
                    SLA &amp; Tanggal Proses
                  </p>
                  <dl className="mt-1.5 space-y-1 text-xs tabular-nums">
                    <div className="flex justify-between gap-2">
                      <dt className="font-mono text-slate-500">TANGGAL_CASE</dt>
                      <dd className="font-mono text-slate-900">
                        {selectedRecord.TANGGAL_CASE
                          ? formatSheetDate(selectedRecord.TANGGAL_CASE)
                          : '—'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="font-mono text-slate-500">TARGET_SLA</dt>
                      <dd className="font-mono text-slate-900">
                        {selectedRecord.TARGET_SLA
                          ? formatSheetDate(selectedRecord.TARGET_SLA)
                          : '—'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="font-mono text-slate-500">
                        TANGGAL_COMPLETE
                      </dt>
                      <dd className="font-mono text-slate-900">
                        {selectedRecord.TANGGAL_COMPLETE
                          ? formatSheetDate(selectedRecord.TANGGAL_COMPLETE)
                          : '—'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="font-mono text-slate-500">SLA_PROSEDUR</dt>
                      <dd className="font-mono text-slate-900">
                        {selectedRecord.SLA_PROSEDUR || '—'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="font-mono text-slate-500">SLA_Complete</dt>
                      <dd className="font-mono text-slate-900">
                        {selectedRecord.SLA_Complete || '—'}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2 border-t border-slate-200 pt-1.5">
                      <dt className="font-mono text-slate-500">
                        COMPLETE / UNCOMPLETE
                      </dt>
                      <dd className="font-mono text-sky-800">
                        {selectedRecord.COMPLETE || '0'} /{' '}
                        {selectedRecord.UNCOMPLETE || '0'}
                      </dd>
                    </div>
                  </dl>
                </div>
              </div>

              {/* Form Update Progress (UPDATE) */}
              <form
                onSubmit={handleUpdateSubmit}
                className="space-y-4 rounded-xl border border-slate-200 p-5"
              >
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2">
                    <ClipboardCheck
                      className="h-4 w-4 text-sky-700"
                      aria-hidden="true"
                    />
                    <h3 className="text-sm font-semibold text-slate-900">
                      Form Update Progress (UPDATE)
                    </h3>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500">
                    PIC Saat Ini: {selectedRecord.PIC}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="update-acct-id"
                      className="block text-xs font-medium text-slate-700"
                    >
                      <span className="font-mono font-semibold">ACCT_ID</span>
                    </label>
                    <input
                      id="update-acct-id"
                      type="text"
                      readOnly
                      value={selectedRecord.ACCT_ID}
                      className="mt-1.5 block w-full rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 font-mono text-xs text-slate-700"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="update-status"
                      className="block text-xs font-medium text-slate-700"
                    >
                      <span className="font-mono font-semibold">STATUS</span>
                    </label>
                    <select
                      id="update-status"
                      disabled={isUpdatingModal}
                      value={updateStatus}
                      onChange={(e) =>
                        handleStatusSelectChange(e.target.value as RefundStatus)
                      }
                      className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 disabled:bg-slate-100"
                    >
                      {STATUS_OPTIONS.map((st) => (
                        <option key={st} value={st}>
                          {st} — {STATUS_META[st].title}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="update-code"
                      className="block text-xs font-medium text-slate-700"
                    >
                      <span className="font-mono font-semibold">CODE</span>{' '}
                      (Kode Alasan Terverifikasi)
                    </label>
                    <select
                      id="update-code"
                      disabled={isUpdatingModal}
                      value={
                        REASON_OPTIONS.some((o) => o.code === updateCode)
                          ? updateCode
                          : 'CUSTOM'
                      }
                      onChange={(e) => {
                        if (e.target.value !== 'CUSTOM') {
                          setUpdateCode(e.target.value);
                        }
                      }}
                      className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 disabled:bg-slate-100"
                    >
                      {REASON_OPTIONS.map((opt) => (
                        <option key={opt.code} value={opt.code}>
                          {opt.code} — {opt.label}
                        </option>
                      ))}
                      {!REASON_OPTIONS.some((o) => o.code === updateCode) && (
                        <option value="CUSTOM">{updateCode}</option>
                      )}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="update-pic"
                      className="block text-xs font-medium text-slate-700"
                    >
                      <span className="font-mono font-semibold">PIC</span>{' '}
                      (Tim Penanggung Jawab)
                    </label>
                    <select
                      id="update-pic"
                      disabled={isUpdatingModal}
                      value={updatePic}
                      onChange={(e) => setUpdatePic(e.target.value as PicTeam)}
                      className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 disabled:bg-slate-100"
                    >
                      {PIC_OPTIONS.map((p) => (
                        <option key={p.code} value={p.code}>
                          {p.code} — {p.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label
                      htmlFor="update-keterangan-case"
                      className="block text-xs font-medium text-slate-700"
                    >
                      <span className="font-mono font-semibold">
                        KETERANGAN_CASE
                      </span>{' '}
                      (No. BA Teknis / No. Voucher Finance / Alasan Penolakan)
                    </label>
                    <input
                      id="update-keterangan-case"
                      type="text"
                      maxLength={BLUEPRINT_LIMITS.KETERANGAN_CASE_MAX}
                      disabled={isUpdatingModal}
                      value={updateKeteranganCase}
                      onChange={(e) => setUpdateKeteranganCase(e.target.value)}
                      placeholder="cth. BA-TECH-2026-0425 atau PV-FIN-2026-0988"
                      className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 disabled:bg-slate-100"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label
                      htmlFor="update-keterangan-cc"
                      className="block text-xs font-medium text-slate-700"
                    >
                      <span className="font-mono font-semibold">
                        KETERANGAN_CC
                      </span>{' '}
                      (Catatan Contact Center / Tindak Lanjut Tim)
                    </label>
                    <textarea
                      id="update-keterangan-cc"
                      rows={2}
                      maxLength={BLUEPRINT_LIMITS.KETERANGAN_CC_MAX}
                      disabled={isUpdatingModal}
                      value={updateKeteranganCc}
                      onChange={(e) => setUpdateKeteranganCc(e.target.value)}
                      placeholder="Catatan tindak lanjut tim CS, Teknis, atau Finance..."
                      className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 disabled:bg-slate-100"
                    />
                  </div>
                </div>

                {updatePayloadPreview && (
                  <details className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
                    <summary className="flex cursor-pointer items-center gap-1.5 font-medium text-slate-700">
                      <Code2
                        className="h-3.5 w-3.5 text-sky-700"
                        aria-hidden="true"
                      />
                      <span>Pratinjau Payload JSON (UPDATE)</span>
                    </summary>
                    <pre className="mt-2 overflow-x-auto font-mono text-[11px] leading-relaxed text-slate-700">
                      {JSON.stringify(
                        { action: 'UPDATE', data: updatePayloadPreview },
                        null,
                        2
                      )}
                    </pre>
                  </details>
                )}

                {modalError && (
                  <div
                    role="alert"
                    className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800"
                  >
                    <AlertCircle
                      className="h-4 w-4 shrink-0 text-red-700"
                      aria-hidden="true"
                    />
                    <span>{modalError}</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    disabled={isUpdatingModal}
                    onClick={closeWorkflowModal}
                    className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={isUpdatingModal}
                    className="inline-flex items-center gap-2 rounded-lg bg-sky-700 px-4 py-2 text-xs font-medium text-white hover:bg-sky-800 disabled:opacity-60 cursor-pointer"
                  >
                    {isUpdatingModal ? (
                      <>
                        <Loader2
                          className="h-4 w-4 animate-spin"
                          aria-hidden="true"
                        />
                        <span>Menyimpan ke Server...</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2
                          className="h-4 w-4 shrink-0"
                          aria-hidden="true"
                        />
                        <span>Simpan Update Progress</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
