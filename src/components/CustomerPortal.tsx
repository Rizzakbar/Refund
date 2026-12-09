import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  Check,
  Clock,
  Loader2,
  MapPin,
  Phone,
  Search,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import {
  formatSheetDate,
  trackRefundInApi,
} from '../services/appsScriptApi';
import { getCustomerProgressNarrative } from '../services/refundStorage';
import {
  CUSTOMER_TYPE_OPTIONS,
  RefundStatus,
  TrackRefundResult,
} from '../types/refund';
import { StatusIndicator } from './StatusIndicator';

interface TimelineStep {
  code: RefundStatus;
  title: string;
  subtitle: string;
  dateLabel?: string;
  state: 'completed' | 'current' | 'upcoming' | 'rejected';
}

export function CustomerPortal() {
  const [acctIdInput, setAcctIdInput] = useState('');
  const [noTlpInput, setNoTlpInput] = useState('');
  const [matchedRecord, setMatchedRecord] = useState<TrackRefundResult | null>(
    null
  );
  const [notFoundMessage, setNotFoundMessage] = useState<string | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanAcctId = acctIdInput.trim().toUpperCase();
    const cleanNoTlp = noTlpInput.trim();
    const phoneDigits = cleanNoTlp.replace(/\D/g, '');

    if (!cleanAcctId && phoneDigits.length < 4) {
      setFormError(
        'Harap isi Nomor Akun / Registrasi (ACCT_ID) dan Nomor Telepon (NO_TLP) Anda.'
      );
      setMatchedRecord(null);
      setNotFoundMessage(null);
      return;
    }
    if (!cleanAcctId) {
      setFormError('Harap masukkan Nomor Akun / Registrasi (ACCT_ID).');
      setMatchedRecord(null);
      setNotFoundMessage(null);
      return;
    }
    if (phoneDigits.length < 4) {
      setFormError(
        'Harap masukkan Nomor Telepon terdaftar (NO_TLP) yang valid.'
      );
      setMatchedRecord(null);
      setNotFoundMessage(null);
      return;
    }

    setFormError(null);
    setNotFoundMessage(null);
    setIsSearching(true);

    try {
      const response = await trackRefundInApi(cleanAcctId, cleanNoTlp);
      if (response.status === 'success') {
        setMatchedRecord(response.data);
        setNotFoundMessage(null);
      } else {
        setMatchedRecord(null);
        setNotFoundMessage(
          response.message ||
            'Data tidak ditemukan atau nomor telepon (NO_TLP) tidak sesuai. Pastikan ACCT_ID dan nomor telepon terdaftar sudah benar.'
        );
      }
    } catch (err) {
      setMatchedRecord(null);
      setFormError(
        err instanceof Error
          ? err.message
          : 'Terjadi kendala saat menghubungi server. Silakan coba beberapa saat lagi.'
      );
    } finally {
      setIsSearching(false);
    }
  };

  const handleResetSearch = () => {
    setMatchedRecord(null);
    setNotFoundMessage(null);
    setFormError(null);
    setAcctIdInput('');
    setNoTlpInput('');
  };

  const progressNarrative = useMemo(() => {
    if (!matchedRecord) return null;
    return getCustomerProgressNarrative(
      matchedRecord.STATUS,
      matchedRecord.PIC_SAAT_INI
    );
  }, [matchedRecord]);

  const timelineSteps: TimelineStep[] = useMemo(() => {
    if (!matchedRecord) return [];

    const current = matchedRecord.STATUS;
    const pic = matchedRecord.PIC_SAAT_INI;
    const narrative = getCustomerProgressNarrative(current, pic);
    const reqDate = matchedRecord.TANGGAL_CASE
      ? formatSheetDate(matchedRecord.TANGGAL_CASE)
      : 'Tercatat';
    const completeDate = matchedRecord.TANGGAL_COMPLETE
      ? formatSheetDate(matchedRecord.TANGGAL_COMPLETE)
      : undefined;

    if (current === 'REJ') {
      return [
        {
          code: 'REQ',
          title: 'Pengajuan Diterima oleh CS',
          subtitle:
            'Permohonan pengembalian dana dicatat dan masuk antrean verifikasi',
          dateLabel: reqDate,
          state: 'completed',
        },
        {
          code: 'VER',
          title: 'Verifikasi & Validasi Teknis Lapangan',
          subtitle:
            'Pemeriksaan teknis lapangan dan validasi dokumen pembatalan',
          dateLabel: 'Selesai',
          state: 'completed',
        },
        {
          code: 'APP',
          title: 'Persetujuan & Antrean Pembayaran Keuangan',
          subtitle: 'Audit nominal pengembalian dan persetujuan pembayaran',
          dateLabel: 'Selesai',
          state: 'completed',
        },
        {
          code: 'REJ',
          title: 'Ditolak / Dibatalkan',
          subtitle: narrative.detail,
          dateLabel: completeDate || 'Ditutup',
          state: 'rejected',
        },
      ];
    }

    const order: RefundStatus[] = ['REQ', 'VER', 'APP', 'PAID'];
    const currentIdx = order.indexOf(current);

    const stepCopy: Record<string, { title: string; subtitle: string }> = {
      REQ: {
        title:
          current === 'REQ' && pic === 'TEKNIS'
            ? 'Pengajuan Diterima · Verifikasi Lapangan Tim Teknis'
            : 'Pengajuan Diterima oleh CS',
        subtitle:
          current === 'REQ'
            ? narrative.headline
            : 'Permohonan pengembalian dana telah dicatat oleh Customer Service',
      },
      VER: {
        title: 'Verifikasi & Validasi Teknis Lapangan',
        subtitle:
          current === 'VER'
            ? narrative.headline
            : 'Peninjauan lokasi lapangan dan validasi dokumen pembatalan selesai',
      },
      APP: {
        title: 'Persetujuan & Antrean Pembayaran Keuangan',
        subtitle:
          current === 'APP'
            ? narrative.headline
            : 'Nominal refund disetujui dan dijadwalkan untuk pencairan dana',
      },
      PAID: {
        title: 'Dana Ditransfer ke Pelanggan',
        subtitle:
          'Pengembalian dana telah ditransfer ke rekening terdaftar Anda',
      },
    };

    return order.map((code, idx) => {
      let state: TimelineStep['state'] = 'upcoming';
      if (current === 'PAID' || idx < currentIdx) {
        state = 'completed';
      } else if (idx === currentIdx) {
        state = 'current';
      }

      let dateLabel = 'Menunggu';
      if (code === 'REQ') {
        dateLabel = reqDate;
      } else if (code === 'PAID' && current === 'PAID') {
        dateLabel = completeDate || 'Selesai';
      } else if (state === 'completed') {
        dateLabel = 'Selesai';
      } else if (state === 'current') {
        dateLabel = 'Sedang Diproses';
      }

      return {
        code,
        title: stepCopy[code].title,
        subtitle: stepCopy[code].subtitle,
        dateLabel,
        state,
      };
    });
  }, [matchedRecord]);

  const showResultsView = Boolean(matchedRecord && progressNarrative);

  return (
    <div className="mx-auto flex min-h-[calc(100vh-9rem)] max-w-5xl flex-col items-center justify-center px-4 py-10 sm:px-6 lg:px-8">
      <AnimatePresence mode="wait">
        {!showResultsView ? (
          <motion.div
            key="search-card"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-[480px]"
          >
            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
              <div className="mb-6">
                <p className="text-xs font-medium tracking-wide text-sky-700">
                  Layanan Pelacakan Mandiri Pelanggan
                </p>
                <h1 className="mt-1.5 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl text-balance">
                  Cek Status Pengembalian Dana
                </h1>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                  Masukkan{' '}
                  <span className="font-mono text-xs font-semibold">ACCT_ID</span>{' '}
                  (<span className="font-mono">NC</span>,{' '}
                  <span className="font-mono">TR-09</span>, atau{' '}
                  <span className="font-mono">BPPD</span>) dan nomor telepon terdaftar (
                  <span className="font-mono text-xs font-semibold">NO_TLP</span>) untuk
                  memeriksa status refund secara langsung.
                </p>
              </div>

              <form onSubmit={handleSubmit} noValidate className="space-y-4">
                <div>
                  <label
                    htmlFor="acct-id-search"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Nomor Akun / Registrasi (<span className="font-mono">ACCT_ID</span>)
                  </label>
                  <input
                    id="acct-id-search"
                    type="text"
                    value={acctIdInput}
                    onChange={(e) => {
                      setAcctIdInput(e.target.value);
                      if (notFoundMessage) setNotFoundMessage(null);
                      if (formError) setFormError(null);
                    }}
                    placeholder="cth. NC-2026-0891"
                    autoComplete="off"
                    className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                  />
                </div>

                <div>
                  <label
                    htmlFor="no-tlp-search"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Nomor Telepon Terdaftar (<span className="font-mono">NO_TLP</span>)
                  </label>
                  <div className="relative mt-1.5">
                    <Phone
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                      aria-hidden="true"
                    />
                    <input
                      id="no-tlp-search"
                      type="tel"
                      value={noTlpInput}
                      onChange={(e) => {
                        setNoTlpInput(e.target.value);
                        if (notFoundMessage) setNotFoundMessage(null);
                        if (formError) setFormError(null);
                      }}
                      placeholder="cth. 0812xxxxxxxx"
                      autoComplete="tel"
                      className="block w-full rounded-lg border border-slate-300 bg-white py-2.5 pl-9 pr-3.5 font-mono text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
                    />
                  </div>
                </div>

                <div className="pt-1">
                  <button
                    type="submit"
                    disabled={isSearching}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-sky-700 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-sky-800 disabled:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:ring-offset-2 whitespace-nowrap cursor-pointer"
                  >
                    {isSearching ? (
                      <>
                        <Loader2
                          className="h-4 w-4 shrink-0 animate-spin"
                          aria-hidden="true"
                        />
                        <span>Mengambil Data dari Server...</span>
                      </>
                    ) : (
                      <>
                        <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>Cek Status Refund</span>
                      </>
                    )}
                  </button>
                </div>

                {(formError || notFoundMessage) && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-xs leading-relaxed text-red-800"
                  >
                    <AlertCircle
                      className="mt-0.5 h-4 w-4 shrink-0 text-red-700"
                      aria-hidden="true"
                    />
                    <span>{formError || notFoundMessage}</span>
                  </div>
                )}
              </form>
            </div>
          </motion.div>
        ) : (
          matchedRecord &&
          progressNarrative && (
            <motion.div
              key="results-view"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
              className="w-full max-w-2xl space-y-5"
            >
              {/* Bilah Aksi Atas */}
              <div className="flex items-center justify-between gap-4">
                <button
                  type="button"
                  onClick={handleResetSearch}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:border-sky-600 hover:text-sky-800 whitespace-nowrap cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Cari Nomor Lain</span>
                </button>

                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-800">
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  <span>Data Langsung dari Server</span>
                </span>
              </div>

              {/* Ringkasan Data Pelacakan dari Server */}
              <section
                aria-label="Ringkasan pengembalian dana"
                className="rounded-xl border border-slate-200 bg-white p-6"
              >
                <div className="flex flex-col justify-between gap-3 border-b border-slate-100 pb-5 sm:flex-row sm:items-start">
                  <div>
                    <p className="font-mono text-xs font-semibold text-sky-700">
                      {matchedRecord.CUSTOMER_TYPE} · {matchedRecord.ACCT_ID}
                      {matchedRecord.CASE_ID
                        ? ` · ${matchedRecord.CASE_ID}`
                        : ''}
                    </p>
                    <h2 className="mt-1 text-lg font-semibold text-slate-900">
                      {progressNarrative.headline}
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
                      {progressNarrative.detail}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-start gap-1.5 sm:items-end">
                    <StatusIndicator
                      status={matchedRecord.STATUS}
                      variant="compact"
                    />
                    <span className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-slate-600">
                      <UserCheck
                        className="h-3.5 w-3.5 text-sky-700"
                        aria-hidden="true"
                      />
                      PIC Saat Ini: {matchedRecord.PIC_SAAT_INI}
                    </span>
                  </div>
                </div>

                <dl className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2">
                  <div>
                    <dt className="text-xs font-medium text-slate-500">
                      Nama Pelanggan (NAMA_PLG)
                    </dt>
                    <dd className="mt-1 text-sm font-semibold text-slate-900">
                      {matchedRecord.NAMA_PLG || '—'}
                    </dd>
                  </div>

                  <div>
                    <dt className="text-xs font-medium text-slate-500">
                      ACCT_ID / CASE_ID
                    </dt>
                    <dd className="mt-1 font-mono text-sm font-semibold text-slate-900">
                      {matchedRecord.ACCT_ID}
                    </dd>
                    <dd className="mt-0.5 font-mono text-xs text-slate-500">
                      {matchedRecord.CASE_ID || '—'} ·{' '}
                      {CUSTOMER_TYPE_OPTIONS[matchedRecord.CUSTOMER_TYPE].label}
                    </dd>
                  </div>

                  <div className="sm:col-span-2">
                    <dt className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                      <MapPin className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                      <span>Alamat Terdaftar (ALAMAT)</span>
                    </dt>
                    <dd className="mt-1 text-sm text-slate-800">
                      {matchedRecord.ALAMAT || '—'}
                    </dd>
                  </div>
                </dl>

                <div className="mt-5 grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 text-xs text-slate-600 sm:grid-cols-3">
                  <div className="flex items-center gap-1.5">
                    <Calendar
                      className="h-3.5 w-3.5 shrink-0 text-slate-400"
                      aria-hidden="true"
                    />
                    <span>
                      Tgl Pengajuan:{' '}
                      <strong className="font-mono font-medium text-slate-900">
                        {formatSheetDate(matchedRecord.TANGGAL_CASE)}
                      </strong>
                    </span>
                  </div>

                  <div>
                    Target SLA:{' '}
                    <strong className="font-mono font-medium text-slate-900">
                      {matchedRecord.TARGET_SLA
                        ? formatSheetDate(matchedRecord.TARGET_SLA)
                        : 'Mengikuti SLA'}
                    </strong>
                  </div>

                  <div>
                    Tgl Selesai:{' '}
                    <strong className="font-mono font-medium text-slate-900">
                      {matchedRecord.TANGGAL_COMPLETE
                        ? formatSheetDate(matchedRecord.TANGGAL_COMPLETE)
                        : 'Dalam Proses'}
                    </strong>
                  </div>
                </div>
              </section>

              {/* Linimasa Vertikal Alur Dokumen */}
              <section
                aria-label="Linimasa alur dokumen"
                className="rounded-xl border border-slate-200 bg-white p-6"
              >
                <div className="mb-6 flex flex-col justify-between gap-1 sm:flex-row sm:items-center">
                  <h3 className="text-base font-semibold text-slate-900">
                    Progres Alur Dokumen
                  </h3>
                  <span className="font-mono text-xs text-slate-500">
                    STATUS: {matchedRecord.STATUS} · PIC:{' '}
                    {matchedRecord.PIC_SAAT_INI}
                  </span>
                </div>

                <ol className="space-y-6">
                  {timelineSteps.map((step, idx) => {
                    const isLast = idx === timelineSteps.length - 1;
                    const isDone = step.state === 'completed';
                    const isCurrent = step.state === 'current';
                    const isRejected = step.state === 'rejected';

                    const circleClass = isDone
                      ? 'border-sky-700 bg-sky-700 text-white'
                      : isCurrent
                        ? 'border-sky-700 bg-sky-50 text-sky-800 ring-4 ring-sky-100'
                        : isRejected
                          ? 'border-red-600 bg-red-600 text-white'
                          : 'border-slate-300 bg-white text-slate-400';

                    return (
                      <li key={step.code} className="relative flex gap-4">
                        {!isLast && (
                          <div
                            aria-hidden="true"
                            className={`absolute left-4 top-9 bottom-0 -mb-6 w-0.5 ${
                              isDone ? 'bg-sky-700' : 'bg-slate-200'
                            }`}
                          />
                        )}

                        <div
                          className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 text-xs font-semibold transition-colors ${circleClass}`}
                        >
                          {isDone ? (
                            <Check className="h-4 w-4" aria-hidden="true" />
                          ) : isRejected ? (
                            <X className="h-4 w-4" aria-hidden="true" />
                          ) : isCurrent ? (
                            <Clock className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <span className="font-mono">{idx + 1}</span>
                          )}
                        </div>

                        <div className="flex-1 pb-1">
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <div className="flex items-center gap-2 text-xs">
                              <span
                                className={`font-mono font-semibold ${
                                  isRejected
                                    ? 'text-red-700'
                                    : isDone || isCurrent
                                      ? 'text-sky-800'
                                      : 'text-slate-400'
                                }`}
                              >
                                {step.code}
                              </span>
                              {isCurrent && (
                                <span className="font-medium text-sky-700">
                                  · Tahap Saat Ini (PIC: {matchedRecord.PIC_SAAT_INI})
                                </span>
                              )}
                              {isRejected && (
                                <span className="font-medium text-red-700">
                                  · Dibatalkan
                                </span>
                              )}
                            </div>

                            <span className="font-mono text-xs text-slate-500 tabular-nums">
                              {step.dateLabel}
                            </span>
                          </div>

                          <p
                            className={`mt-1 text-sm font-semibold ${
                              step.state === 'upcoming'
                                ? 'text-slate-400'
                                : 'text-slate-900'
                            }`}
                          >
                            {step.title}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {step.subtitle}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </section>
            </motion.div>
          )
        )}
      </AnimatePresence>
    </div>
  );
}
