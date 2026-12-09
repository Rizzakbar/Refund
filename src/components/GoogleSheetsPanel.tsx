import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FolderOpen,
  Loader2,
  Plus,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import { useFirebase } from '../contexts/FirebaseContext';
import {
  DriveSpreadsheetFile,
  SHEET_COLUMNS,
  SheetImportedRow,
  SpreadsheetMetadata,
  WorkspaceAuthExpiredError,
  createRefundSpreadsheet,
  extractSpreadsheetId,
  getSpreadsheetMetadata,
  isSafeGoogleDocUrl,
  listDriveSpreadsheets,
  readRefundRowsFromSheet,
  writeRefundsToSheet,
} from '../services/googleSheets';
import { createRefundInApi } from '../services/appsScriptApi';
import { RefundRecord } from '../types/refund';
import { GoogleSignInButton } from './GoogleSignInButton';

interface GoogleSheetsPanelProps {
  records: RefundRecord[];
  canCreate: boolean;
  onImported: () => Promise<void>;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

export function GoogleSheetsPanel({
  records,
  canCreate,
  onImported,
  onNotify,
  onClose,
}: GoogleSheetsPanelProps) {
  const {
    authLoading,
    workspaceAccessToken,
    connectWorkspaceSheets,
    invalidateWorkspaceToken,
  } = useFirebase();

  const [driveFiles, setDriveFiles] = useState<DriveSpreadsheetFile[]>([]);
  const [isLoadingDrive, setIsLoadingDrive] = useState(false);

  const [spreadsheetInput, setSpreadsheetInput] = useState('');
  const [metadata, setMetadata] = useState<SpreadsheetMetadata | null>(null);
  const [selectedSheetTitle, setSelectedSheetTitle] = useState('');
  const [isLoadingMeta, setIsLoadingMeta] = useState(false);

  const [importedRows, setImportedRows] = useState<SheetImportedRow[] | null>(
    null
  );
  const [skippedCount, setSkippedCount] = useState(0);
  const [isReadingSheet, setIsReadingSheet] = useState(false);
  const [isImportingRows, setIsImportingRows] = useState(false);

  const [isCreatingSheet, setIsCreatingSheet] = useState(false);
  const [isSyncConfirmOpen, setIsSyncConfirmOpen] = useState(false);
  const [isWritingSheet, setIsWritingSheet] = useState(false);

  const [panelError, setPanelError] = useState<string | null>(null);

  const existingAcctIds = useMemo(
    () => new Set(records.map((r) => r.ACCT_ID.trim().toUpperCase())),
    [records]
  );

  const newImportRows = useMemo(() => {
    if (!importedRows) return [];
    return importedRows.filter(
      (row) => !existingAcctIds.has(row.payload.ACCT_ID.trim().toUpperCase())
    );
  }, [importedRows, existingAcctIds]);

  const handleApiError = (err: unknown, fallbackMsg: string) => {
    if (err instanceof WorkspaceAuthExpiredError) {
      invalidateWorkspaceToken();
      setPanelError(err.message);
      return;
    }
    setPanelError(err instanceof Error ? err.message : fallbackMsg);
  };

  const handleConnectGoogle = async () => {
    setPanelError(null);
    try {
      const token = await connectWorkspaceSheets();
      if (token) {
        onNotify('Akun Google terhubung untuk akses Google Drive & Sheets.');
      }
    } catch (err) {
      handleApiError(err, 'Gagal menghubungkan akun Google.');
    }
  };

  const handleLoadDriveFiles = async () => {
    if (!workspaceAccessToken) return;
    setPanelError(null);
    setIsLoadingDrive(true);
    try {
      const files = await listDriveSpreadsheets(workspaceAccessToken);
      setDriveFiles(files);
      if (files.length === 0) {
        onNotify(
          'Tidak ditemukan file Google Sheets di Google Drive Anda.'
        );
      }
    } catch (err) {
      handleApiError(err, 'Gagal memuat daftar file Google Drive.');
    } finally {
      setIsLoadingDrive(false);
    }
  };

  const handleOpenSpreadsheetById = async (rawIdOrUrl: string) => {
    if (!workspaceAccessToken) return;
    const id = extractSpreadsheetId(rawIdOrUrl);
    if (!id) {
      setPanelError(
        'Masukkan ID Spreadsheet atau URL Google Sheets (https://docs.google.com/spreadsheets/d/...) yang valid.'
      );
      return;
    }

    setPanelError(null);
    setIsLoadingMeta(true);
    setImportedRows(null);
    setSkippedCount(0);
    try {
      const meta = await getSpreadsheetMetadata(workspaceAccessToken, id);
      setMetadata(meta);
      setSpreadsheetInput(meta.spreadsheetId);
      setSelectedSheetTitle(meta.sheets[0]?.title ?? '');
    } catch (err) {
      handleApiError(err, 'Gagal membaca metadata spreadsheet.');
    } finally {
      setIsLoadingMeta(false);
    }
  };

  const handleConnectFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await handleOpenSpreadsheetById(spreadsheetInput);
  };

  const handleCreateNewSpreadsheet = async () => {
    if (!workspaceAccessToken) return;
    setPanelError(null);
    setIsCreatingSheet(true);
    setImportedRows(null);
    try {
      const meta = await createRefundSpreadsheet(workspaceAccessToken);
      setMetadata(meta);
      setSpreadsheetInput(meta.spreadsheetId);
      setSelectedSheetTitle(meta.sheets[0]?.title ?? 'Refund_Master');
      setDriveFiles((prev) => [
        {
          id: meta.spreadsheetId,
          name: meta.title,
          webViewLink: meta.spreadsheetUrl,
        },
        ...prev.filter((f) => f.id !== meta.spreadsheetId),
      ]);
      onNotify(
        `Spreadsheet baru "${meta.title}" berhasil dibuat dengan kolom Portal Refund.`
      );
    } catch (err) {
      handleApiError(err, 'Gagal membuat spreadsheet baru.');
    } finally {
      setIsCreatingSheet(false);
    }
  };

  const handleReadSheetRows = async () => {
    if (!workspaceAccessToken || !metadata || !selectedSheetTitle) return;
    setPanelError(null);
    setIsReadingSheet(true);
    try {
      const res = await readRefundRowsFromSheet(
        workspaceAccessToken,
        metadata.spreadsheetId,
        selectedSheetTitle
      );
      setImportedRows(res.rows);
      setSkippedCount(res.skippedCount);
      onNotify(
        `Terbaca ${res.rows.length} baris valid dari tab "${selectedSheetTitle}".`
      );
    } catch (err) {
      handleApiError(err, 'Gagal membaca isi Google Sheet.');
    } finally {
      setIsReadingSheet(false);
    }
  };

  const handleImportNewRows = async () => {
    if (!canCreate || newImportRows.length === 0) return;
    setPanelError(null);
    setIsImportingRows(true);
    let successCount = 0;
    try {
      for (const row of newImportRows) {
        await createRefundInApi(row.payload);
        successCount += 1;
      }
      await onImported();
      setImportedRows(null);
      setSkippedCount(0);
      onNotify(
        `${successCount} baris baru dari Google Sheets berhasil dikirim ke database.`
      );
    } catch (err) {
      setPanelError(
        err instanceof Error
          ? `Berhasil mengimpor ${successCount} baris, lalu gagal: ${err.message}`
          : 'Gagal mengimpor baris ke server.'
      );
    } finally {
      setIsImportingRows(false);
    }
  };

  const handleConfirmWriteToSheet = async () => {
    if (!workspaceAccessToken || !metadata || !selectedSheetTitle) return;
    setPanelError(null);
    setIsWritingSheet(true);
    try {
      const result = await writeRefundsToSheet(
        workspaceAccessToken,
        metadata.spreadsheetId,
        selectedSheetTitle,
        records
      );
      setIsSyncConfirmOpen(false);
      onNotify(
        `${records.length} data refund berhasil disinkronkan ke tab "${selectedSheetTitle}" (${result.updatedRange}).`
      );
    } catch (err) {
      setIsSyncConfirmOpen(false);
      handleApiError(err, 'Gagal menulis data ke Google Sheets.');
    } finally {
      setIsWritingSheet(false);
    }
  };

  return (
    <section
      aria-label="Integrasi Google Sheets"
      className="mt-6 rounded-xl border border-emerald-200 bg-white p-6"
    >
      <div className="flex flex-col justify-between gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200">
            <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Integrasi Database Google Sheets
            </h2>
            <p className="text-xs text-slate-500">
              Hubungkan Google Drive &amp; Google Sheets untuk memilih
              spreadsheet existing, mengimpor data baru ke Firestore, atau
              menyinkronkan tabel master refund ke tab pilihan Anda.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1 self-start rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Tutup Panel</span>
        </button>
      </div>

      {panelError && (
        <div
          role="alert"
          className="mt-4 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
        >
          <AlertCircle
            className="mt-0.5 h-4 w-4 shrink-0 text-red-700"
            aria-hidden="true"
          />
          <span>{panelError}</span>
        </div>
      )}

      {!workspaceAccessToken ? (
        <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-6">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="max-w-xl">
              <p className="text-sm font-semibold text-slate-900">
                Hubungkan Izin Google Sheets &amp; Drive
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Untuk alasan keamanan, token akses Google hanya disimpan di
                memori selama sesi aktif. Masuk kembali dengan Google untuk
                membaca dan memperbarui Google Sheets Anda.
              </p>
            </div>
            <div className="shrink-0">
              <GoogleSignInButton
                onClick={handleConnectGoogle}
                disabled={authLoading}
                label={
                  authLoading
                    ? 'Menghubungkan...'
                    : 'Sign in with Google'
                }
              />
            </div>
          </div>
        </div>
      ) : (
        <div className="mt-5 space-y-5">
          {/* Langkah 1: Pilih Spreadsheet dari Drive / URL / Buat Baru */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <form
              onSubmit={handleConnectFormSubmit}
              className="flex flex-col gap-2 sm:flex-row lg:col-span-7"
            >
              <input
                type="text"
                value={spreadsheetInput}
                onChange={(e) => setSpreadsheetInput(e.target.value)}
                placeholder="Tempel URL Google Sheets atau Spreadsheet ID..."
                aria-label="URL atau ID Spreadsheet Google Sheets"
                className="block flex-1 rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs text-slate-900 placeholder:font-sans placeholder:text-slate-400 focus:border-sky-600 focus:outline-none focus:ring-2 focus:ring-sky-600/20"
              />
              <button
                type="submit"
                disabled={isLoadingMeta}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-700 px-4 py-2 text-xs font-medium text-white hover:bg-sky-800 disabled:opacity-60 whitespace-nowrap cursor-pointer"
              >
                {isLoadingMeta ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Muat Spreadsheet</span>
              </button>
            </form>

            <div className="flex flex-wrap items-center gap-2 lg:col-span-5 lg:justify-end">
              <button
                type="button"
                disabled={isLoadingDrive}
                onClick={handleLoadDriveFiles}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:border-sky-600 hover:text-sky-800 disabled:opacity-60 whitespace-nowrap cursor-pointer"
              >
                {isLoadingDrive ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Pilih dari Drive</span>
              </button>

              <button
                type="button"
                disabled={isCreatingSheet}
                onClick={handleCreateNewSpreadsheet}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-60 whitespace-nowrap cursor-pointer"
              >
                {isCreatingSheet ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Buat Spreadsheet Baru</span>
              </button>
            </div>
          </div>

          {/* Daftar File Google Drive */}
          {driveFiles.length > 0 && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-semibold text-slate-700">
                Spreadsheet Google Drive Terbaru ({driveFiles.length})
              </p>
              <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {driveFiles.map((file) => {
                  const isSelected = metadata?.spreadsheetId === file.id;
                  return (
                    <button
                      key={file.id}
                      type="button"
                      onClick={() => handleOpenSpreadsheetById(file.id)}
                      className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                        isSelected
                          ? 'border-sky-600 bg-sky-50 text-sky-900'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-sky-400'
                      }`}
                    >
                      <span className="truncate font-medium">{file.name}</span>
                      <span className="shrink-0 font-mono text-[10px] text-slate-400">
                        {file.id.slice(0, 8)}...
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Langkah 2: Metadata Spreadsheet Terhubung, Pemilihan Tab & Aksi Baca/Tulis */}
          {metadata && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-5 space-y-4">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div>
                  <p className="text-xs font-medium text-emerald-700">
                    Spreadsheet Terhubung
                  </p>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-slate-900">
                      {metadata.title}
                    </h3>
                    {isSafeGoogleDocUrl(metadata.spreadsheetUrl) && (
                      <a
                        href={metadata.spreadsheetUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:text-sky-900 hover:underline"
                      >
                        <span>Buka di Sheets</span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                  <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                    ID: {metadata.spreadsheetId}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label
                    htmlFor="sheet-tab-select"
                    className="text-xs font-medium text-slate-700"
                  >
                    Tab Sheet:
                  </label>
                  <select
                    id="sheet-tab-select"
                    value={selectedSheetTitle}
                    onChange={(e) => {
                      setSelectedSheetTitle(e.target.value);
                      setImportedRows(null);
                      setSkippedCount(0);
                    }}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-900"
                  >
                    {metadata.sheets.map((s) => (
                      <option key={s.sheetId} value={s.title}>
                        {s.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
                <p className="text-xs text-slate-600">
                  Kolom standar:{' '}
                  <span className="font-mono text-[11px] text-slate-800">
                    {SHEET_COLUMNS.slice(0, 6).join(', ')}, ... ({SHEET_COLUMNS.length} kolom)
                  </span>
                </p>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={!selectedSheetTitle || isReadingSheet}
                    onClick={handleReadSheetRows}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:border-sky-600 hover:text-sky-800 disabled:opacity-60 cursor-pointer"
                  >
                    {isReadingSheet ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>Baca Data dari Sheet</span>
                  </button>

                  <button
                    type="button"
                    disabled={!selectedSheetTitle || isWritingSheet}
                    onClick={() => setIsSyncConfirmOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-60 cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      Sinkronkan {records.length} Data ke Sheet
                    </span>
                  </button>
                </div>
              </div>

              {/* Pratinjau Hasil Baca dari Google Sheet */}
              {importedRows !== null && (
                <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-3">
                  <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                    <div className="text-xs text-slate-700">
                      <span className="font-semibold text-slate-900">
                        Hasil Pembacaan Tab &ldquo;{selectedSheetTitle}&rdquo;:
                      </span>{' '}
                      <span className="font-mono font-semibold text-sky-800">
                        {importedRows.length} baris valid
                      </span>
                      {' · '}
                      <span className="font-mono font-semibold text-emerald-700">
                        {newImportRows.length} data baru
                      </span>
                      {skippedCount > 0 && (
                        <>
                          {' · '}
                          <span className="text-amber-700">
                            {skippedCount} baris dilewati (kolom wajib belum lengkap)
                          </span>
                        </>
                      )}
                    </div>

                    {canCreate && newImportRows.length > 0 && (
                      <button
                        type="button"
                        disabled={isImportingRows}
                        onClick={handleImportNewRows}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-sky-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-sky-800 disabled:opacity-60 cursor-pointer"
                      >
                        {isImportingRows ? (
                          <Loader2
                            className="h-3.5 w-3.5 animate-spin"
                            aria-hidden="true"
                          />
                        ) : (
                          <CheckCircle2
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                        )}
                        <span>
                          Impor {newImportRows.length} Baris Baru ke Database
                        </span>
                      </button>
                    )}
                  </div>

                  {newImportRows.length > 0 ? (
                    <div className="max-h-48 overflow-auto rounded-md border border-slate-100">
                      <table className="w-full border-collapse text-left text-[11px]">
                        <thead>
                          <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                            <th className="px-2.5 py-2 font-mono">Baris</th>
                            <th className="px-2.5 py-2 font-mono">ACCT_ID</th>
                            <th className="px-2.5 py-2 font-mono">CASE_ID</th>
                            <th className="px-2.5 py-2 font-mono">NAMA_PLG</th>
                            <th className="px-2.5 py-2 font-mono">NO_TLP</th>
                            <th className="px-2.5 py-2 font-mono">CODE</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {newImportRows.slice(0, 15).map((item) => (
                            <tr key={item.rowNumber}>
                              <td className="px-2.5 py-1.5 font-mono text-slate-500">
                                #{item.rowNumber}
                              </td>
                              <td className="px-2.5 py-1.5 font-mono font-semibold text-slate-900">
                                {item.payload.ACCT_ID}
                              </td>
                              <td className="px-2.5 py-1.5 font-mono text-slate-700">
                                {item.payload.CASE_ID}
                              </td>
                              <td className="px-2.5 py-1.5 text-slate-900">
                                {item.payload.NAMA_PLG}
                              </td>
                              <td className="px-2.5 py-1.5 font-mono text-slate-700">
                                {item.payload.NO_TLP}
                              </td>
                              <td className="px-2.5 py-1.5 font-mono text-sky-800">
                                {item.payload.CODE}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">
                      Semua `ACCT_ID` pada sheet ini sudah ada di database atau
                      belum ada baris baru untuk diimpor.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Dialog Konfirmasi Wajib Sebelum Menulis/Menimpa Data Google Sheets */}
      {isSyncConfirmOpen && metadata && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="sheets-confirm-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3
              id="sheets-confirm-title"
              className="text-base font-semibold text-slate-900"
            >
              Konfirmasi Sinkronisasi ke Google Sheets
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              Tindakan ini akan membersihkan dan menulis ulang isi tab{' '}
              <strong className="font-mono text-slate-900">
                {selectedSheetTitle}
              </strong>{' '}
              pada spreadsheet{' '}
              <strong className="text-slate-900">{metadata.title}</strong>{' '}
              dengan{' '}
              <strong className="font-mono text-slate-900">
                {records.length} baris data refund
              </strong>{' '}
              (total {records.length + 1} baris termasuk header).
            </p>
            <p className="mt-2 text-xs text-amber-800">
              Data sebelumnya di tab tersebut akan digantikan oleh data terbaru
              dari server.
            </p>

            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={isWritingSheet}
                onClick={() => setIsSyncConfirmOpen(false)}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isWritingSheet}
                onClick={handleConfirmWriteToSheet}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-800 disabled:opacity-60 cursor-pointer"
              >
                {isWritingSheet ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Konfirmasi &amp; Tulis ke Sheets</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
