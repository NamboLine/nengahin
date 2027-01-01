"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  CaseDetail,
  CaseListItem,
  CaseStatus,
  DecisionType,
} from "@/types/moderator";

const STATUS_META: Record<CaseStatus, { label: string; badgeClass: string }> = {
  OPEN: {
    label: "Baru Masuk",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
  },
  INVESTIGATING: {
    label: "Sedang Diperiksa",
    badgeClass: "bg-sky-50 text-sky-700 border-sky-200",
  },
  AWAITING_EVIDENCE: {
    label: "Menunggu Bukti",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
  },
  GATE_1_REVIEW: {
    label: "Konfirmasi Pembeli & Penjual",
    badgeClass: "bg-indigo-50 text-indigo-700 border-indigo-200",
  },
  GATE_2_MODERATOR: {
    label: "Perlu Keputusanmu",
    badgeClass: "bg-blue-50 text-[#0B3D78] border-blue-200 font-semibold",
  },
  RESOLVED: {
    label: "Selesai",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  REJECTED: {
    label: "Ditolak",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200",
  },
};

const RECOMMENDATION_LABEL: Record<string, string> = {
  REFUND_BUYER: "Kembalikan dana penuh ke pembeli",
  COURIER_CLAIM_AND_REFUND: "Refund pembeli + ajukan klaim ke kurir",
  PARTIAL_REFUND: "Kembalikan sebagian dana ke pembeli",
  RETURN_AND_REFUND: "Retur barang lalu kembalikan dana",
  RELEASE_TO_SELLER: "Tolak komplain, teruskan dana ke penjual",
  REQUEST_MORE_EVIDENCE: "Minta bukti tambahan dulu",
};

const FAULT_LABEL: Record<string, string> = {
  SELLER_PACKING: "Proses pengemasan penjual",
  COURIER_TRANSIT: "Proses pengiriman kurir",
  BUYER_CLAIM: "Klaim pembeli perlu dicek ulang",
  LISTING_MISMATCH: "Deskripsi produk tidak sesuai",
  UNDETERMINED: "Belum bisa dipastikan",
};

function formatRupiah(amount: number | null | undefined) {
  if (amount == null) return "-";
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(amount);
}

function formatDateTime(iso: string | null | undefined) {
  if (!iso) return "-";
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(iso));
}

export default function ModeratorDashboard() {
  const router = useRouter();
  const [cases, setCases] = useState<CaseListItem[]>([]);
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);
  const [detail, setDetail] = useState<CaseDetail | null>(null);

  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [activeTab, setActiveTab] = useState<"summary" | "evidence" | "audit">(
    "summary"
  );

  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [runningCheck, setRunningCheck] = useState(false);
  const [submittingDecision, setSubmittingDecision] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // State form keputusan Gerbang 2
  const [decision, setDecision] = useState<DecisionType>("FULL_REFUND");
  const [refundAmount, setRefundAmount] = useState<string>("");
  const [fileCourierClaim, setFileCourierClaim] = useState(false);
  const [overrideReason, setOverrideReason] = useState("");
  const [evidenceInstruction, setEvidenceInstruction] = useState("");
  const [requestedFromRole, setRequestedFromRole] = useState<
    "BUYER" | "SELLER"
  >("BUYER");

  const loadCases = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await fetch("/api/cases", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Gagal mengambil daftar kasus.");
      }
      const list: CaseListItem[] = data.cases ?? [];
      setCases(list);
      setSelectedCaseId((prev) => prev ?? list[0]?.id ?? null);
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Gagal memuat daftar kasus.",
      });
    } finally {
      setLoadingList(false);
    }
  }, []);

  const loadCaseDetail = useCallback(async (caseId: string) => {
    setLoadingDetail(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/cases/${caseId}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Gagal membuka detail kasus.");
      }
      const loaded: CaseDetail = data.case;
      setDetail(loaded);

      // Isi form keputusan sesuai saran sistem biar moderator lebih cepat review
      const latestFile = loaded.caseFiles[0];
      if (latestFile) {
        const rec = latestFile.recommendation;
        if (rec === "COURIER_CLAIM_AND_REFUND") {
          setDecision("FULL_REFUND");
          setFileCourierClaim(true);
        } else if (rec === "PARTIAL_REFUND") {
          setDecision("PARTIAL_REFUND");
          setFileCourierClaim(false);
        } else if (rec === "RELEASE_TO_SELLER") {
          setDecision("REJECT");
          setFileCourierClaim(false);
        } else if (rec === "REQUEST_MORE_EVIDENCE") {
          setDecision("REQUEST_MORE_EVIDENCE");
          setFileCourierClaim(false);
        } else {
          setDecision("FULL_REFUND");
          setFileCourierClaim(false);
        }
        setRefundAmount(
          latestFile.recommendedAmount
            ? String(latestFile.recommendedAmount)
            : ""
        );
      }
      setOverrideReason("");
      setEvidenceInstruction("");
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Gagal membuka berkas kasus.",
      });
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadCases();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadCases]);

  useEffect(() => {
    if (!selectedCaseId) return;
    const timer = setTimeout(() => {
      void loadCaseDetail(selectedCaseId);
    }, 0);
    return () => clearTimeout(timer);
  }, [selectedCaseId, loadCaseDetail]);

  const filteredCases = useMemo(() => {
    return cases.filter((item) => {
      const matchStatus =
        statusFilter === "ALL" || item.status === statusFilter;
      const q = searchQuery.trim().toLowerCase();
      const matchSearch =
        !q ||
        item.caseCode.toLowerCase().includes(q) ||
        item.order.orderCode.toLowerCase().includes(q) ||
        item.complaintSummary.toLowerCase().includes(q);
      return matchStatus && matchSearch;
    });
  }, [cases, statusFilter, searchQuery]);

  const stats = useMemo(() => {
    return {
      needDecision: cases.filter((c) => c.status === "GATE_2_MODERATOR").length,
      waitingGate1: cases.filter((c) => c.status === "GATE_1_REVIEW").length,
      waitingEvidence: cases.filter((c) => c.status === "AWAITING_EVIDENCE")
        .length,
      done: cases.filter(
        (c) => c.status === "RESOLVED" || c.status === "REJECTED"
      ).length,
    };
  }, [cases]);

  const latestFile = detail?.caseFiles[0] ?? null;
  const content = latestFile?.contentJson ?? null;

  const canDecide =
    detail != null &&
    latestFile != null &&
    detail.status !== "OPEN" &&
    detail.status !== "INVESTIGATING" &&
    detail.status !== "RESOLVED" &&
    detail.status !== "REJECTED";

  async function handleRunInvestigation() {
    if (!detail) return;
    setRunningCheck(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/cases/${detail.id}/investigate`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Pemeriksaan gagal dijalankan.");
      }
      setFeedback({
        type: "success",
        text: "Pemeriksaan selesai. Berkas kasus sudah diperbarui.",
      });
      await Promise.all([loadCases(), loadCaseDetail(detail.id)]);
    } catch (err) {
      setFeedback({
        type: "error",
        text:
          err instanceof Error ? err.message : "Pemeriksaan gagal dijalankan.",
      });
    } finally {
      setRunningCheck(false);
    }
  }

  async function handleSubmitDecision(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || !latestFile) return;

    setSubmittingDecision(true);
    setFeedback(null);

    try {
      const payload = {
        idempotencyKey: `mod-${detail.id}-${latestFile.version}-${Date.now()}`,
        caseFileId: latestFile.id,
        decision,
        refundAmount:
          decision === "PARTIAL_REFUND" ? Number(refundAmount) : null,
        fileCourierClaim:
          decision === "FULL_REFUND" || decision === "PARTIAL_REFUND"
            ? fileCourierClaim
            : false,
        overrideReason: overrideReason.trim() || null,
        evidenceInstruction:
          decision === "REQUEST_MORE_EVIDENCE"
            ? evidenceInstruction.trim()
            : undefined,
        requestedFromRole:
          decision === "REQUEST_MORE_EVIDENCE" ? requestedFromRole : undefined,
      };

      const res = await fetch(`/api/cases/${detail.id}/decisions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || "Keputusan belum bisa disimpan.");
      }

      setFeedback({
        type: "success",
        text:
          decision === "REQUEST_MORE_EVIDENCE"
            ? "Permintaan bukti tambahan sudah dikirim ke pihak terkait."
            : "Keputusan berhasil disimpan dan langsung dicatat ke log audit.",
      });
      await Promise.all([loadCases(), loadCaseDetail(detail.id)]);
    } catch (err) {
      setFeedback({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Terjadi kendala saat menyimpan keputusan.",
      });
    } finally {
      setSubmittingDecision(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Header */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Image
              src="/logo-nengahin.png"
              alt="Logo NengahIn"
              width={36}
              height={36}
              className="h-9 w-9 object-contain"
            />
            <div>
              <h1 className="text-lg font-bold tracking-tight text-[#0B3D78]">
                NengahIn
              </h1>
              <p className="text-xs text-slate-500">
                Pusat Resolusi Sengketa
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden rounded-full bg-blue-50 px-3 py-1.5 text-xs font-medium text-[#0B3D78] sm:block">
              Mode Moderator
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Keluar
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {/* Ringkasan Angka */}
        <section className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <SummaryCard
            label="Perlu Keputusanmu"
            value={stats.needDecision}
            accent="text-[#0B3D78]"
            note="Siap ditinjau di Gerbang 2"
          />
          <SummaryCard
            label="Konfirmasi Pihak"
            value={stats.waitingGate1}
            accent="text-indigo-700"
            note="Pembeli & penjual cek fakta"
          />
          <SummaryCard
            label="Menunggu Bukti"
            value={stats.waitingEvidence}
            accent="text-amber-700"
            note="Bukti tambahan belum lengkap"
          />
          <SummaryCard
            label="Kasus Selesai"
            value={stats.done}
            accent="text-emerald-700"
            note="Sudah ada keputusan akhir"
          />
        </section>

        {/* Pesan Status */}
        {feedback && (
          <div
            className={`mb-4 rounded-xl border px-4 py-3 text-sm ${
              feedback.type === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-rose-200 bg-rose-50 text-rose-800"
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Layout Utama: Antrean Kasus (Kiri) + Berkas Kasus (Kanan) */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Kolom Kiri: Antrean Kasus */}
          <aside className="lg:col-span-4">
            <div className="rounded-2xl border border-slate-200 bg-white shadow-xs">
              <div className="border-b border-slate-100 p-4">
                <h2 className="text-base font-semibold text-slate-900">
                  Antrean Kasus
                </h2>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari kode kasus atau pesanan..."
                  className="mt-3 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-[#0A74C9]"
                />
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {[
                    { key: "ALL", label: "Semua" },
                    { key: "GATE_2_MODERATOR", label: "Perlu Diputuskan" },
                    { key: "GATE_1_REVIEW", label: "Gerbang 1" },
                    { key: "AWAITING_EVIDENCE", label: "Kurang Bukti" },
                    { key: "RESOLVED", label: "Selesai" },
                  ].map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setStatusFilter(tab.key)}
                      className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${
                        statusFilter === tab.key
                          ? "bg-[#0B3D78] text-white"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="max-h-[68vh] divide-y divide-slate-100 overflow-y-auto">
                {loadingList ? (
                  <p className="p-6 text-center text-sm text-slate-500">
                    Sedang memuat antrean kasus...
                  </p>
                ) : filteredCases.length === 0 ? (
                  <p className="p-6 text-center text-sm text-slate-500">
                    Belum ada kasus yang cocok dengan filter ini.
                  </p>
                ) : (
                  filteredCases.map((item) => {
                    const meta = STATUS_META[item.status];
                    const isSelected = item.id === selectedCaseId;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setSelectedCaseId(item.id)}
                        className={`w-full p-4 text-left transition ${
                          isSelected
                            ? "bg-blue-50/70 ring-1 ring-inset ring-[#0A74C9]/40"
                            : "hover:bg-slate-50"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-sm font-semibold text-[#0B3D78]">
                            {item.caseCode}
                          </span>
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[11px] ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                        </div>
                        <p className="mt-1 line-clamp-2 text-xs text-slate-600">
                          {item.complaintSummary}
                        </p>
                        <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                          <span>
                            {item.caseType === "BUYER_COMPLAINT"
                              ? "Komplain Pembeli"
                              : "Sengketa Retur Penjual"}
                          </span>
                          <span className="font-medium text-slate-700">
                            {formatRupiah(item.order.totalAmount)}
                          </span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </aside>

          {/* Kolom Kanan: Detail Berkas Kasus */}
          <section className="lg:col-span-8">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              {loadingDetail ? (
                <p className="py-16 text-center text-sm text-slate-500">
                  Sedang membuka berkas kasus...
                </p>
              ) : !detail ? (
                <p className="py-16 text-center text-sm text-slate-500">
                  Pilih salah satu kasus di sebelah kiri untuk melihat berkasnya.
                </p>
              ) : (
                <>
                  {/* Header Kasus */}
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-xl font-bold text-slate-900">
                          {detail.caseCode}
                        </h2>
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-xs ${
                            STATUS_META[detail.status].badgeClass
                          }`}
                        >
                          {STATUS_META[detail.status].label}
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-slate-500">
                        Pesanan {detail.order.orderCode} • Total{" "}
                        <span className="font-semibold text-slate-800">
                          {formatRupiah(detail.order.totalAmount)}
                        </span>
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        Pembeli: {detail.order.buyer?.name ?? "-"} • Penjual:{" "}
                        {detail.order.seller?.storeName ||
                          detail.order.seller?.name ||
                          "-"}
                      </p>
                    </div>

                    {detail.status !== "RESOLVED" &&
                      detail.status !== "REJECTED" && (
                        <button
                          type="button"
                          onClick={handleRunInvestigation}
                          disabled={runningCheck}
                          className="rounded-xl bg-[#0A74C9] px-4 py-2 text-sm font-medium text-white hover:bg-[#0B3D78] disabled:opacity-50"
                        >
                          {runningCheck
                            ? "Sedang memeriksa..."
                            : latestFile
                              ? "Periksa Ulang Berkas"
                              : "Mulai Pemeriksaan"}
                        </button>
                      )}
                  </div>

                  {/* Navigasi Tab */}
                  <div className="mt-4 flex gap-2 border-b border-slate-100 pb-3">
                    {[
                      { id: "summary", label: "Ringkasan & Keputusan" },
                      { id: "evidence", label: "Bukti & Fakta (Gerbang 1)" },
                      { id: "audit", label: "Kronologi & Log Audit" },
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() =>
                          setActiveTab(
                            tab.id as "summary" | "evidence" | "audit"
                          )
                        }
                        className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                          activeTab === tab.id
                            ? "bg-[#0B3D78] text-white"
                            : "text-slate-600 hover:bg-slate-100"
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  {/* TAB 1: RINGKASAN & FORM KEPUTUSAN */}
                  {activeTab === "summary" && (
                    <div className="mt-5 space-y-5">
                      <div className="rounded-xl bg-slate-50 p-4">
                        <h3 className="text-sm font-semibold text-slate-800">
                          Keluhan yang Diajukan
                        </h3>
                        <p className="mt-1 text-sm leading-relaxed text-slate-700">
                          {detail.complaintSummary}
                        </p>
                      </div>

                      {content ? (
                        <div className="rounded-xl border border-blue-100 bg-blue-50/40 p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 className="text-sm font-semibold text-[#0B3D78]">
                              Hasil Pemeriksaan Berkas (Versi{" "}
                              {latestFile?.version})
                            </h3>
                            <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-medium text-[#0B3D78] shadow-2xs">
                              Tingkat keyakinan:{" "}
                              {Math.round(content.confidenceScore * 100)}%
                            </span>
                          </div>

                          {content.status === "BELUM_BISA_DIPASTIKAN" && (
                            <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                              <strong>Belum bisa dipastikan:</strong> bukti yang
                              masuk belum cukup kuat untuk langsung memutus
                              dana. Sebaiknya minta bukti tambahan dulu.
                            </div>
                          )}

                          <p className="mt-3 text-sm text-slate-700">
                            {content.summary}
                          </p>

                          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <div className="rounded-lg bg-white p-3">
                              <span className="text-xs text-slate-500">
                                Dugaan Titik Masalah
                              </span>
                              <p className="mt-0.5 text-sm font-semibold text-slate-900">
                                {FAULT_LABEL[content.suspectedFaultPoint] ??
                                  content.suspectedFaultPoint}
                              </p>
                            </div>
                            <div className="rounded-lg bg-white p-3">
                              <span className="text-xs text-slate-500">
                                Saran Tindakan
                              </span>
                              <p className="mt-0.5 text-sm font-semibold text-[#0B3D78]">
                                {RECOMMENDATION_LABEL[
                                  content.recommendedAction
                                ] ?? content.recommendedAction}
                              </p>
                              {latestFile?.recommendedAmount != null && (
                                <p className="text-xs text-slate-600">
                                  Estimasi nominal:{" "}
                                  {formatRupiah(latestFile.recommendedAmount)}
                                </p>
                              )}
                            </div>
                          </div>

                          <p className="mt-3 text-xs leading-relaxed text-slate-600">
                            <strong>Pertimbangan:</strong>{" "}
                            {content.recommendationRationale}
                          </p>
                        </div>
                      ) : (
                        <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
                          Kasus ini belum diperiksa. Klik{" "}
                          <strong>Mulai Pemeriksaan</strong> di kanan atas
                          untuk menyusun berkas kasusnya.
                        </div>
                      )}

                      {/* Form Keputusan Moderator (Gerbang 2) */}
                      {canDecide && (
                        <form
                          onSubmit={handleSubmitDecision}
                          className="rounded-xl border border-slate-200 p-4"
                        >
                          <h3 className="text-base font-semibold text-slate-900">
                            Keputusan Moderator (Gerbang 2)
                          </h3>
                          <p className="mt-0.5 text-xs text-slate-500">
                            Dana baru akan bergerak setelah kamu menekan tombol
                            simpan keputusan di bawah.
                          </p>

                          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <div>
                              <label className="block text-xs font-medium text-slate-700">
                                Pilih Keputusan
                              </label>
                              <select
                                value={decision}
                                onChange={(e) =>
                                  setDecision(e.target.value as DecisionType)
                                }
                                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#0A74C9]"
                              >
                                <option value="FULL_REFUND">
                                  Kembalikan Dana Penuh (
                                  {formatRupiah(detail.order.totalAmount)})
                                </option>
                                <option value="PARTIAL_REFUND">
                                  Kembalikan Dana Sebagian
                                </option>
                                <option value="RESEND">
                                  Minta Penjual Kirim Ulang Barang
                                </option>
                                <option value="REJECT">
                                  Tolak Komplain (Dana ke Penjual)
                                </option>
                                <option value="REQUEST_MORE_EVIDENCE">
                                  Minta Bukti Tambahan
                                </option>
                              </select>
                            </div>

                            {decision === "PARTIAL_REFUND" && (
                              <div>
                                <label className="block text-xs font-medium text-slate-700">
                                  Nominal Refund (Rp)
                                </label>
                                <input
                                  type="number"
                                  min={1}
                                  max={detail.order.totalAmount - 1}
                                  required
                                  value={refundAmount}
                                  onChange={(e) =>
                                    setRefundAmount(e.target.value)
                                  }
                                  placeholder="Contoh: 150000"
                                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#0A74C9]"
                                />
                              </div>
                            )}
                          </div>

                          {(decision === "FULL_REFUND" ||
                            decision === "PARTIAL_REFUND") && (
                            <label className="mt-3 flex items-center gap-2 text-sm text-slate-700">
                              <input
                                type="checkbox"
                                checked={fileCourierClaim}
                                onChange={(e) =>
                                  setFileCourierClaim(e.target.checked)
                                }
                                className="h-4 w-4 rounded border-slate-300 text-[#0B3D78]"
                              />
                              Ajukan klaim ganti rugi ke kurir (saldo penjual
                              tidak dipotong)
                            </label>
                          )}

                          {decision === "REQUEST_MORE_EVIDENCE" && (
                            <div className="mt-4 space-y-3">
                              <div>
                                <label className="block text-xs font-medium text-slate-700">
                                  Minta Bukti ke Siapa?
                                </label>
                                <select
                                  value={requestedFromRole}
                                  onChange={(e) =>
                                    setRequestedFromRole(
                                      e.target.value as "BUYER" | "SELLER"
                                    )
                                  }
                                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                                >
                                  <option value="BUYER">Pembeli</option>
                                  <option value="SELLER">Penjual</option>
                                </select>
                              </div>
                              <div>
                                <label className="block text-xs font-medium text-slate-700">
                                  Bukti Spesifik yang Diminta
                                </label>
                                <textarea
                                  rows={2}
                                  required
                                  value={evidenceInstruction}
                                  onChange={(e) =>
                                    setEvidenceInstruction(e.target.value)
                                  }
                                  placeholder="Contoh: Tolong unggah foto seluruh isi paket beserta resi yang terbaca jelas."
                                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#0A74C9]"
                                />
                              </div>
                            </div>
                          )}

                          <div className="mt-4">
                            <label className="block text-xs font-medium text-slate-700">
                              Catatan / Alasan Moderator{" "}
                              <span className="font-normal text-slate-500">
                                (wajib diisi minimal 10 karakter kalau keputusan
                                beda dari saran sistem)
                              </span>
                            </label>
                            <textarea
                              rows={2}
                              value={overrideReason}
                              onChange={(e) =>
                                setOverrideReason(e.target.value)
                              }
                              placeholder="Tulis alasan singkat untuk catatan audit..."
                              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#0A74C9]"
                            />
                          </div>

                          <div className="mt-4 flex justify-end">
                            <button
                              type="submit"
                              disabled={submittingDecision}
                              className="rounded-xl bg-[#0B3D78] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#082d59] disabled:opacity-50"
                            >
                              {submittingDecision
                                ? "Menyimpan..."
                                : "Simpan & Jalankan Keputusan"}
                            </button>
                          </div>
                        </form>
                      )}

                      {/* Riwayat Keputusan jika sudah ada */}
                      {detail.decisions.length > 0 && (
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
                          <h3 className="text-sm font-semibold text-emerald-900">
                            Keputusan yang Sudah Dijalankan
                          </h3>
                          <ul className="mt-2 space-y-2 text-sm text-emerald-950">
                            {detail.decisions.map((d) => (
                              <li
                                key={d.id}
                                className="rounded-lg bg-white p-3"
                              >
                                <div className="flex items-center justify-between">
                                  <span className="font-semibold">
                                    {d.decision}
                                  </span>
                                  <span className="text-xs text-slate-500">
                                    {formatDateTime(d.decidedAt)}
                                  </span>
                                </div>
                                {d.refundAmount != null && (
                                  <p className="text-xs text-slate-600">
                                    Nominal: {formatRupiah(d.refundAmount)}
                                  </p>
                                )}
                                {d.overrideReason && (
                                  <p className="mt-1 text-xs text-slate-600">
                                    Alasan moderator: {d.overrideReason}
                                  </p>
                                )}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}

                  {/* TAB 2: BUKTI & FAKTA GERBANG 1 */}
                  {activeTab === "evidence" && (
                    <div className="mt-5 space-y-5">
                      {content && content.contradictionsDetected.length > 0 && (
                        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4">
                          <h3 className="text-sm font-semibold text-rose-900">
                            Bukti yang Bertentangan
                          </h3>
                          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-rose-800">
                            {content.contradictionsDetected.map((c, idx) => (
                              <li key={idx}>{c}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">
                          Perbandingan Bukti
                        </h3>
                        <div className="mt-2 space-y-2">
                          {content?.evidenceComparisons.length ? (
                            content.evidenceComparisons.map((item, idx) => (
                              <div
                                key={idx}
                                className="rounded-xl border border-slate-200 p-3 text-sm"
                              >
                                <div className="flex items-center justify-between">
                                  <span className="font-semibold text-slate-800">
                                    {item.aspect}
                                  </span>
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                                      item.match
                                        ? "bg-emerald-50 text-emerald-700"
                                        : "bg-rose-50 text-rose-700"
                                    }`}
                                  >
                                    {item.match ? "Cocok" : "Beda"}
                                  </span>
                                </div>
                                <p className="mt-1 text-xs text-slate-600">
                                  Seharusnya: {item.expected} • Temuan:{" "}
                                  {item.observed}
                                </p>
                              </div>
                            ))
                          ) : (
                            <p className="text-sm text-slate-500">
                              Belum ada data perbandingan bukti.
                            </p>
                          )}
                        </div>
                      </div>

                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">
                          Tanggapan Pembeli & Penjual (Gerbang 1)
                        </h3>
                        <div className="mt-2 space-y-2">
                          {detail.facts.length > 0 ? (
                            detail.facts.map((fact) => (
                              <div
                                key={fact.id}
                                className="rounded-xl border border-slate-200 p-3"
                              >
                                <p className="text-sm text-slate-800">
                                  {fact.statement}
                                </p>
                                <div className="mt-2 flex flex-wrap gap-2">
                                  {fact.responses.length === 0 ? (
                                    <span className="text-xs text-slate-400">
                                      Belum ada tanggapan
                                    </span>
                                  ) : (
                                    fact.responses.map((res) => (
                                      <span
                                        key={res.id}
                                        className={`rounded-full px-2.5 py-0.5 text-xs ${
                                          res.response === "CONFIRMED"
                                            ? "bg-emerald-50 text-emerald-700"
                                            : "bg-rose-50 text-rose-700"
                                        }`}
                                      >
                                        {res.user?.name ?? "Pengguna"}:{" "}
                                        {res.response === "CONFIRMED"
                                          ? "Setuju"
                                          : "Membantah"}
                                      </span>
                                    ))
                                  )}
                                </div>
                              </div>
                            ))
                          ) : (
                            <p className="text-sm text-slate-500">
                              Belum ada daftar fakta bersama.
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* TAB 3: KRONOLOGI & LOG AUDIT */}
                  {activeTab === "audit" && (
                    <div className="mt-5 space-y-5">
                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">
                          Kronologi Kasus
                        </h3>
                        <ol className="mt-2 space-y-2 border-l-2 border-slate-200 pl-4">
                          {content?.chronology.length ? (
                            content.chronology.map((ev, idx) => (
                              <li key={idx} className="text-sm">
                                <span className="text-xs font-medium text-[#0A74C9]">
                                  {ev.stage} • {formatDateTime(ev.timestamp)}
                                </span>
                                <p className="text-slate-700">{ev.summary}</p>
                              </li>
                            ))
                          ) : (
                            <p className="text-sm text-slate-500">
                              Kronologi akan muncul setelah pemeriksaan berjalan.
                            </p>
                          )}
                        </ol>
                      </div>

                      <div>
                        <h3 className="text-sm font-semibold text-slate-900">
                          Catatan Audit
                        </h3>
                        <div className="mt-2 space-y-1.5">
                          {detail.auditLogs.map((log) => (
                            <div
                              key={log.id}
                              className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs"
                            >
                              <div>
                                <span className="font-semibold text-slate-800">
                                  {log.action}
                                </span>{" "}
                                <span className="text-slate-500">
                                  oleh {log.actor?.name ?? log.actorType}
                                </span>
                              </div>
                              <span className="text-slate-400">
                                {formatDateTime(log.createdAt)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}

function SummaryCard({
  label,
  value,
  accent,
  note,
}: {
  label: string;
  value: number;
  accent: string;
  note: string;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className={`mt-1 text-2xl font-bold ${accent}`}>{value}</p>
      <p className="mt-1 text-[11px] text-slate-400">{note}</p>
    </div>
  );
}