"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  CaseListItem,
  CaseStatus,
  EvidenceType,
  PartyUser,
  SellerCaseDetail,
  SellerEvidenceStage,
  SellerOrder,
} from "@/types/seller";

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
    label: "Perlu Bukti Tambahan",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200 font-semibold",
  },
  GATE_1_REVIEW: {
    label: "Perlu Tanggapanmu",
    badgeClass: "bg-blue-50 text-[#0B3D78] border-blue-200 font-semibold",
  },
  GATE_2_MODERATOR: {
    label: "Ditinjau Moderator",
    badgeClass: "bg-indigo-50 text-indigo-700 border-indigo-200",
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

async function computeFileSha256(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const hashBuffer = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export default function SellerDashboard() {
  const router = useRouter();

  const [currentUser, setCurrentUser] = useState<PartyUser | null>(null);
  const [cases, setCases] = useState<CaseListItem[]>([]);
  const [orders, setOrders] = useState<SellerOrder[]>([]);
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SellerCaseDetail | null>(null);

  const [viewMode, setViewMode] = useState<"cases" | "new-return">("cases");
  const [activeTab, setActiveTab] = useState<"facts" | "evidence" | "status">(
    "facts"
  );

  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // State tanggapan fakta (Gerbang 1)
  const [disputeReasons, setDisputeReasons] = useState<Record<string, string>>(
    {}
  );
  const [respondingFactId, setRespondingFactId] = useState<string | null>(null);

  // State unggah bukti
  const [uploadStage, setUploadStage] =
    useState<SellerEvidenceStage>("PACKING");
  const [uploadType, setUploadType] = useState<EvidenceType>("PHOTO");
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadCaption, setUploadCaption] = useState("");
  const [sellerNotes, setSellerNotes] = useState("");
  const [recordedWeight, setRecordedWeight] = useState("");
  const [selectedRequestId, setSelectedRequestId] = useState<string>("");
  const [uploading, setUploading] = useState(false);

  // State ajukan sengketa retur baru
  const [returnOrderId, setReturnOrderId] = useState("");
  const [returnItemId, setReturnItemId] = useState("");
  const [returnQty, setReturnQty] = useState(1);
  const [returnIssueType, setReturnIssueType] = useState("DAMAGED_ITEM");
  const [returnSummary, setReturnSummary] = useState("");
  const [submittingReturn, setSubmittingReturn] = useState(false);

  const loadInitialData = useCallback(async () => {
    setLoadingList(true);
    try {
      const [meRes, casesRes, ordersRes] = await Promise.all([
        fetch("/api/auth/me", { cache: "no-store" }),
        fetch("/api/cases", { cache: "no-store" }),
        fetch("/api/orders", { cache: "no-store" }),
      ]);

      const meData = await meRes.json();
      if (meData.authenticated && meData.user) {
        setCurrentUser(meData.user);
      }

      const casesData = await casesRes.json();
      if (!casesRes.ok) {
        throw new Error(casesData.error || "Gagal memuat daftar kasus.");
      }
      const list: CaseListItem[] = casesData.cases ?? [];
      setCases(list);
      setSelectedCaseId((prev) => prev ?? list[0]?.id ?? null);

      const ordersData = await ordersRes.json();
      if (ordersRes.ok) {
        setOrders(ordersData.orders ?? []);
      }
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Gagal memuat data toko.",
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
      setDetail(data.case as SellerCaseDetail);
      setSelectedRequestId("");
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Gagal memuat berkas kasus.",
      });
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadInitialData();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadInitialData]);

  useEffect(() => {
    if (!selectedCaseId) return;
    const timer = setTimeout(() => {
      void loadCaseDetail(selectedCaseId);
    }, 0);
    return () => clearTimeout(timer);
  }, [selectedCaseId, loadCaseDetail]);

  const stats = useMemo(() => {
    return {
      needResponse: cases.filter((c) => c.status === "GATE_1_REVIEW").length,
      needEvidence: cases.filter((c) => c.status === "AWAITING_EVIDENCE")
        .length,
      inModerator: cases.filter((c) => c.status === "GATE_2_MODERATOR").length,
      done: cases.filter(
        (c) => c.status === "RESOLVED" || c.status === "REJECTED"
      ).length,
    };
  }, [cases]);

  const pendingSellerRequests = useMemo(() => {
    if (!detail || !currentUser) return [];
    return detail.evidenceRequests.filter(
      (req) =>
        req.status === "PENDING" && req.requestedFrom?.id === currentUser.id
    );
  }, [detail, currentUser]);

  const eligibleOrdersForReturn = useMemo(() => {
    return orders.filter(
      (o) =>
        !o.cases.some(
          (c) => c.status !== "RESOLVED" && c.status !== "REJECTED"
        )
    );
  }, [orders]);

  const selectedReturnOrder = useMemo(() => {
    return eligibleOrdersForReturn.find((o) => o.id === returnOrderId) ?? null;
  }, [eligibleOrdersForReturn, returnOrderId]);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  async function handleRespondFact(
    factId: string,
    response: "CONFIRMED" | "DISPUTED"
  ) {
    if (!detail) return;
    const reason = disputeReasons[factId]?.trim() ?? "";

    if (response === "DISPUTED" && reason.length < 5) {
      setFeedback({
        type: "error",
        text: "Tulis alasan bantahan dulu ya (minimal 5 karakter).",
      });
      return;
    }

    setRespondingFactId(factId);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/cases/${detail.id}/facts/${factId}/respond`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            response,
            reason: response === "DISPUTED" ? reason : undefined,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Tanggapan gagal dikirim.");
      }

      setFeedback({
        type: "success",
        text: data.promotedToGate2
          ? "Semua fakta sudah ditanggapi kedua pihak. Kasus sekarang diteruskan ke moderator."
          : "Tanggapan kamu berhasil disimpan.",
      });
      await Promise.all([loadInitialData(), loadCaseDetail(detail.id)]);
    } catch (err) {
      setFeedback({
        type: "error",
        text:
          err instanceof Error ? err.message : "Gagal menyimpan tanggapan.",
      });
    } finally {
      setRespondingFactId(null);
    }
  }

  async function handleUploadEvidence(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || !uploadFile) {
      setFeedback({
        type: "error",
        text: "Pilih file foto, video, atau dokumen terlebih dahulu.",
      });
      return;
    }

    setUploading(true);
    setFeedback(null);
    try {
      // 1. Minta signed upload URL ke backend
      const urlRes = await fetch("/api/evidence/upload-url", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: detail.order.id,
          fileName: uploadFile.name,
          mimeType: uploadFile.type || "image/jpeg",
          sizeBytes: uploadFile.size,
          evidenceType: uploadType,
          stage: uploadStage,
        }),
      });
      const urlData = await urlRes.json();
      if (!urlRes.ok) {
        throw new Error(urlData.error || "Gagal menyiapkan ruang unggah file.");
      }

      // 2. Upload file langsung ke storage
      const putRes = await fetch(urlData.signedUrl, {
        method: "PUT",
        headers: { "Content-Type": uploadFile.type || "application/octet-stream" },
        body: uploadFile,
      });
      if (!putRes.ok) {
        throw new Error("File gagal diunggah ke penyimpanan.");
      }

      // 3. Hitung SHA-256 & catat metadata ke database
      const sha256 = await computeFileSha256(uploadFile);
      const regRes = await fetch("/api/evidence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: detail.order.id,
          caseId: detail.id,
          requestId: selectedRequestId || undefined,
          stage: uploadStage,
          evidenceType: uploadType,
          storagePath: urlData.storagePath,
          mimeType: uploadFile.type || "image/jpeg",
          sizeBytes: uploadFile.size,
          sha256,
          caption: uploadCaption.trim() || undefined,
          sellerNotes:
            uploadStage === "PACKING" && sellerNotes.trim()
              ? sellerNotes.trim()
              : undefined,
          recordedWeightGrams:
            uploadStage === "PACKING" && recordedWeight
              ? Number(recordedWeight)
              : undefined,
        }),
      });
      const regData = await regRes.json();
      if (!regRes.ok) {
        throw new Error(regData.error || "Bukti gagal dicatat ke kasus.");
      }

      setUploadFile(null);
      setUploadCaption("");
      setSellerNotes("");
      setRecordedWeight("");
      setSelectedRequestId("");
      setFeedback({
        type: "success",
        text: "Bukti berhasil diunggah dan langsung masuk ke berkas kasus.",
      });
      await Promise.all([loadInitialData(), loadCaseDetail(detail.id)]);
    } catch (err) {
      setFeedback({
        type: "error",
        text: err instanceof Error ? err.message : "Gagal mengunggah bukti.",
      });
    } finally {
      setUploading(false);
    }
  }

  async function handleCreateReturnDispute(e: React.FormEvent) {
    e.preventDefault();
    if (!returnOrderId || !returnItemId) {
      setFeedback({
        type: "error",
        text: "Pilih pesanan dan produk yang bermasalah dulu ya.",
      });
      return;
    }

    setSubmittingReturn(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/cases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: returnOrderId,
          complaintSummary: returnSummary.trim(),
          items: [
            {
              orderItemId: returnItemId,
              issueType: returnIssueType,
              qtyAffected: returnQty,
            },
          ],
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Sengketa retur gagal diajukan.");
      }

      setReturnOrderId("");
      setReturnItemId("");
      setReturnSummary("");
      setViewMode("cases");
      setSelectedCaseId(data.case.id);
      setFeedback({
        type: "success",
        text: `Sengketa retur ${data.case.caseCode} berhasil dibuat. Kamu bisa langsung unggah foto/video pembukaan paket retur di tab Bukti.`,
      });
      await loadInitialData();
    } catch (err) {
      setFeedback({
        type: "error",
        text:
          err instanceof Error
            ? err.message
            : "Gagal mengajukan sengketa retur.",
      });
    } finally {
      setSubmittingReturn(false);
    }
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

          <div className="flex items-center gap-2.5">
            <div className="hidden rounded-full bg-blue-50 px-3 py-1.5 text-xs font-medium text-[#0B3D78] sm:block">
              Mode Penjual
            </div>
            <button
              type="button"
              onClick={() =>
                setViewMode(viewMode === "cases" ? "new-return" : "cases")
              }
              className="rounded-lg bg-[#0A74C9] px-3 py-1.5 text-sm font-medium text-white hover:bg-[#0B3D78]"
            >
              {viewMode === "cases"
                ? "+ Ajukan Sengketa Retur"
                : "Kembali ke Daftar Kasus"}
            </button>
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
            label="Perlu Tanggapanmu"
            value={stats.needResponse}
            accent="text-[#0B3D78]"
            note="Cek fakta bersama di Gerbang 1"
          />
          <SummaryCard
            label="Perlu Bukti Tambahan"
            value={stats.needEvidence}
            accent="text-amber-700"
            note="Unggah foto/video yang diminta"
          />
          <SummaryCard
            label="Ditinjau Moderator"
            value={stats.inModerator}
            accent="text-indigo-700"
            note="Menunggu keputusan akhir"
          />
          <SummaryCard
            label="Selesai"
            value={stats.done}
            accent="text-emerald-700"
            note="Kasus sudah ditutup"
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

        {/* MODE 1: FORM AJUKAN SENGKETA RETUR */}
        {viewMode === "new-return" ? (
          <section className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <h2 className="text-lg font-bold text-slate-900">
              Ajukan Sengketa Barang Retur
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              Isi form berikut jika barang retur yang sampai kembali ke toko
              isinya kurang, rusak, atau berbeda dari yang kamu kirim.
            </p>

            <form
              onSubmit={handleCreateReturnDispute}
              className="mt-5 space-y-4"
            >
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Pilih Pesanan
                </label>
                <select
                  required
                  value={returnOrderId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setReturnOrderId(id);
                    const found = eligibleOrdersForReturn.find(
                      (o) => o.id === id
                    );
                    setReturnItemId(found?.items[0]?.id ?? "");
                    setReturnQty(1);
                  }}
                  className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#0A74C9]"
                >
                  <option value="">-- Pilih pesanan --</option>
                  {eligibleOrdersForReturn.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.orderCode} • {o.buyer?.name ?? "Pembeli"} (
                      {formatRupiah(o.totalAmount)})
                    </option>
                  ))}
                </select>
              </div>

              {selectedReturnOrder && (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Produk yang Bermasalah
                    </label>
                    <select
                      required
                      value={returnItemId}
                      onChange={(e) => setReturnItemId(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      {selectedReturnOrder.items.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.productName} (qty: {item.qty})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Jenis Masalah Retur
                    </label>
                    <select
                      value={returnIssueType}
                      onChange={(e) => setReturnIssueType(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm"
                    >
                      <option value="MISSING_ITEM">Isi retur kurang</option>
                      <option value="WRONG_ITEM">Barang retur ditukar/beda</option>
                      <option value="DAMAGED_ITEM">Barang retur rusak</option>
                      <option value="NOT_AS_DESCRIBED">
                        Kondisi tidak sesuai saat dikirim
                      </option>
                    </select>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Ceritakan Kondisi Barang Retur yang Diterima
                </label>
                <textarea
                  rows={3}
                  required
                  minLength={10}
                  value={returnSummary}
                  onChange={(e) => setReturnSummary(e.target.value)}
                  placeholder="Contoh: Paket retur baru diterima hari ini, segel sudah terbuka dan 1 unit aksesoris di dalamnya tidak ada."
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#0A74C9]"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setViewMode("cases")}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submittingReturn}
                  className="rounded-xl bg-[#0B3D78] px-5 py-2 text-sm font-semibold text-white hover:bg-[#082d59] disabled:opacity-50"
                >
                  {submittingReturn ? "Mengirim..." : "Kirim Laporan Retur"}
                </button>
              </div>
            </form>
          </section>
        ) : (
          /* MODE 2: DAFTAR KASUS & DETAIL */
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Kiri: Daftar Kasus Toko */}
            <aside className="lg:col-span-4">
              <div className="rounded-2xl border border-slate-200 bg-white shadow-xs">
                <div className="border-b border-slate-100 p-4">
                  <h2 className="text-base font-semibold text-slate-900">
                    Kasus di Tokomu
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Pilih kasus untuk melihat fakta dan mengunggah bukti.
                  </p>
                </div>

                <div className="max-h-[68vh] divide-y divide-slate-100 overflow-y-auto">
                  {loadingList ? (
                    <p className="p-6 text-center text-sm text-slate-500">
                      Memuat daftar kasus...
                    </p>
                  ) : cases.length === 0 ? (
                    <p className="p-6 text-center text-sm text-slate-500">
                      Belum ada komplain atau sengketa untuk tokomu.
                    </p>
                  ) : (
                    cases.map((item) => {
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
                            <span>{item.order.orderCode}</span>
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

            {/* Kanan: Detail Kasus */}
            <section className="lg:col-span-8">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                {loadingDetail ? (
                  <p className="py-16 text-center text-sm text-slate-500">
                    Sedang membuka detail kasus...
                  </p>
                ) : !detail ? (
                  <p className="py-16 text-center text-sm text-slate-500">
                    Pilih salah satu kasus di sebelah kiri.
                  </p>
                ) : (
                  <>
                    {/* Header Kasus */}
                    <div className="border-b border-slate-100 pb-4">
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
                        Pesanan {detail.order.orderCode} • Pembeli:{" "}
                        {detail.order.buyer?.name ?? "-"} •{" "}
                        <span className="font-semibold text-slate-800">
                          {formatRupiah(detail.order.totalAmount)}
                        </span>
                      </p>
                      <p className="mt-2 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
                        {detail.complaintSummary}
                      </p>
                    </div>

                    {/* Peringatan Permintaan Bukti jika ada */}
                    {pendingSellerRequests.length > 0 && (
                      <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
                        <h3 className="text-sm font-semibold text-amber-900">
                          Ada Permintaan Bukti Tambahan untuk Tokomu
                        </h3>
                        <ul className="mt-2 space-y-2 text-xs text-amber-900">
                          {pendingSellerRequests.map((req) => (
                            <li
                              key={req.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/80 p-2.5"
                            >
                              <span>
                                <strong>{req.instruction}</strong> (batas:{" "}
                                {formatDateTime(req.dueAt)})
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedRequestId(req.id);
                                  setActiveTab("evidence");
                                }}
                                className="rounded-lg bg-amber-600 px-2.5 py-1 font-medium text-white hover:bg-amber-700"
                              >
                                Unggah Sekarang
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* Tab Navigasi */}
                    <div className="mt-4 flex gap-2 border-b border-slate-100 pb-3">
                      {[
                        { id: "facts", label: "Konfirmasi Fakta (Gerbang 1)" },
                        { id: "evidence", label: "Unggah & Daftar Bukti" },
                        { id: "status", label: "Hasil & Keputusan" },
                      ].map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() =>
                            setActiveTab(
                              tab.id as "facts" | "evidence" | "status"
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

                    {/* TAB 1: KONFIRMASI FAKTA GERBANG 1 */}
                    {activeTab === "facts" && (
                      <div className="mt-5 space-y-3">
                        <p className="text-xs text-slate-500">
                          Pembeli dan penjual melihat daftar fakta yang sama.
                          Konfirmasi kalau sesuai, atau bantah dengan alasan
                          jelas kalau ada yang keliru.
                        </p>

                        {detail.facts.length === 0 ? (
                          <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
                            Daftar fakta belum tersedia (kasus masih dalam tahap
                            pemeriksaan awal).
                          </div>
                        ) : (
                          detail.facts.map((fact) => {
                            const myResp = fact.responses.find(
                              (r) => r.user?.id === currentUser?.id
                            );
                            const isClosed =
                              detail.status === "RESOLVED" ||
                              detail.status === "REJECTED";

                            return (
                              <div
                                key={fact.id}
                                className="rounded-xl border border-slate-200 p-4"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                                    {fact.stage}
                                  </span>
                                  {myResp && (
                                    <span
                                      className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                                        myResp.response === "CONFIRMED"
                                          ? "bg-emerald-50 text-emerald-700"
                                          : "bg-rose-50 text-rose-700"
                                      }`}
                                    >
                                      Tanggapanmu:{" "}
                                      {myResp.response === "CONFIRMED"
                                        ? "Setuju"
                                        : "Membantah"}
                                    </span>
                                  )}
                                </div>

                                <p className="mt-2 text-sm text-slate-800">
                                  {fact.statement}
                                </p>

                                {!isClosed && (
                                  <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
                                    <input
                                      type="text"
                                      value={disputeReasons[fact.id] ?? ""}
                                      onChange={(e) =>
                                        setDisputeReasons((prev) => ({
                                          ...prev,
                                          [fact.id]: e.target.value,
                                        }))
                                      }
                                      placeholder="Jika ingin membantah, tulis alasan singkat di sini..."
                                      className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs outline-none focus:border-[#0A74C9]"
                                    />
                                    <div className="flex gap-2">
                                      <button
                                        type="button"
                                        disabled={respondingFactId === fact.id}
                                        onClick={() =>
                                          handleRespondFact(
                                            fact.id,
                                            "CONFIRMED"
                                          )
                                        }
                                        className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                                      >
                                        Setuju dengan Fakta Ini
                                      </button>
                                      <button
                                        type="button"
                                        disabled={respondingFactId === fact.id}
                                        onClick={() =>
                                          handleRespondFact(fact.id, "DISPUTED")
                                        }
                                        className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                                      >
                                        Bantah
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>
                    )}

                    {/* TAB 2: UNGGAH & DAFTAR BUKTI */}
                    {activeTab === "evidence" && (
                      <div className="mt-5 space-y-5">
                        {detail.status !== "RESOLVED" &&
                          detail.status !== "REJECTED" && (
                            <form
                              onSubmit={handleUploadEvidence}
                              className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3"
                            >
                              <h3 className="text-sm font-semibold text-slate-900">
                                Unggah Bukti dari Penjual
                              </h3>

                              {selectedRequestId && (
                                <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
                                  Mengunggah untuk memenuhi permintaan bukti
                                  khusus.{" "}
                                  <button
                                    type="button"
                                    onClick={() => setSelectedRequestId("")}
                                    className="underline"
                                  >
                                    Batalkan tautan
                                  </button>
                                </p>
                              )}

                              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                <div>
                                  <label className="block text-xs font-medium text-slate-700">
                                    Tahap Bukti
                                  </label>
                                  <select
                                    value={uploadStage}
                                    onChange={(e) =>
                                      setUploadStage(
                                        e.target.value as SellerEvidenceStage
                                      )
                                    }
                                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                                  >
                                    <option value="PACKING">
                                      Saat Pengepakan (Packing)
                                    </option>
                                    <option value="SHIPPING">
                                      Saat Diserahkan ke Kurir
                                    </option>
                                    <option value="RETURN_RECEIVED">
                                      Saat Menerima Barang Retur
                                    </option>
                                    <option value="LISTING">
                                      Halaman Produk (Listing)
                                    </option>
                                  </select>
                                </div>

                                <div>
                                  <label className="block text-xs font-medium text-slate-700">
                                    Jenis Bukti
                                  </label>
                                  <select
                                    value={uploadType}
                                    onChange={(e) =>
                                      setUploadType(
                                        e.target.value as EvidenceType
                                      )
                                    }
                                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                                  >
                                    <option value="PHOTO">Foto Barang</option>
                                    <option value="VIDEO">
                                      Video Pengepakan / Unboxing Retur
                                    </option>
                                    <option value="WEIGHT_PHOTO">
                                      Foto Timbangan Paket
                                    </option>
                                    <option value="SHIPPING_LABEL">
                                      Foto Label Resi
                                    </option>
                                    <option value="DOCUMENT">Dokumen</option>
                                  </select>
                                </div>
                              </div>

                              {uploadStage === "PACKING" && (
                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                  <div>
                                    <label className="block text-xs font-medium text-slate-700">
                                      Berat Paket Tercatat (gram, opsional)
                                    </label>
                                    <input
                                      type="number"
                                      min={1}
                                      value={recordedWeight}
                                      onChange={(e) =>
                                        setRecordedWeight(e.target.value)
                                      }
                                      placeholder="Contoh: 1200"
                                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-xs font-medium text-slate-700">
                                      Catatan Pengepakan (opsional)
                                    </label>
                                    <input
                                      type="text"
                                      value={sellerNotes}
                                      onChange={(e) =>
                                        setSellerNotes(e.target.value)
                                      }
                                      placeholder="Contoh: Sudah pakai bubble wrap 3 lapis"
                                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                                    />
                                  </div>
                                </div>
                              )}

                              <div>
                                <label className="block text-xs font-medium text-slate-700">
                                  Keterangan Singkat (opsional)
                                </label>
                                <input
                                  type="text"
                                  value={uploadCaption}
                                  onChange={(e) =>
                                    setUploadCaption(e.target.value)
                                  }
                                  placeholder="Contoh: Foto timbangan sebelum paket diserahkan ke kurir"
                                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                                />
                              </div>

                              <div>
                                <label className="block text-xs font-medium text-slate-700">
                                  Pilih File (JPG, PNG, WEBP, MP4, PDF)
                                </label>
                                <input
                                  type="file"
                                  accept="image/*,video/mp4,application/pdf"
                                  onChange={(e) =>
                                    setUploadFile(e.target.files?.[0] ?? null)
                                  }
                                  className="mt-1 block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-[#0B3D78] file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-white hover:file:bg-[#082d59]"
                                />
                              </div>

                              <div className="flex justify-end">
                                <button
                                  type="submit"
                                  disabled={uploading}
                                  className="rounded-xl bg-[#0B3D78] px-4 py-2 text-sm font-semibold text-white hover:bg-[#082d59] disabled:opacity-50"
                                >
                                  {uploading
                                    ? "Sedang mengunggah..."
                                    : "Unggah Bukti"}
                                </button>
                              </div>
                            </form>
                          )}

                        <div>
                          <h3 className="text-sm font-semibold text-slate-900">
                            Bukti yang Sudah Masuk ({detail.evidenceFiles.length})
                          </h3>
                          <div className="mt-2 space-y-2">
                            {detail.evidenceFiles.length === 0 ? (
                              <p className="text-sm text-slate-500">
                                Belum ada bukti yang diunggah.
                              </p>
                            ) : (
                              detail.evidenceFiles.map((ev) => (
                                <div
                                  key={ev.id}
                                  className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2.5 text-xs"
                                >
                                  <div>
                                    <span className="font-semibold text-slate-800">
                                      {ev.evidenceType}
                                    </span>{" "}
                                    •{" "}
                                    <span className="text-slate-500">
                                      Tahap {ev.stage}
                                    </span>
                                    <p className="text-slate-400">
                                      Diunggah oleh{" "}
                                      {ev.uploadedBy?.name ?? "Pengguna"}
                                    </p>
                                  </div>
                                  <span className="text-slate-400">
                                    {formatDateTime(ev.uploadedAt)}
                                  </span>
                                </div>
                              ))
                            )}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* TAB 3: HASIL & KEPUTUSAN */}
                    {activeTab === "status" && (
                      <div className="mt-5 space-y-4">
                        {detail.caseFiles[0] ? (
                          <div className="rounded-xl border border-blue-100 bg-blue-50/40 p-4 text-sm">
                            <h3 className="font-semibold text-[#0B3D78]">
                              Ringkasan Berkas Kasus (Versi{" "}
                              {detail.caseFiles[0].version})
                            </h3>
                            <p className="mt-2 text-slate-700">
                              {detail.caseFiles[0].contentJson.summary}
                            </p>
                          </div>
                        ) : (
                          <p className="text-sm text-slate-500">
                            Berkas hasil pemeriksaan masih disusun.
                          </p>
                        )}

                        {detail.decisions.length > 0 ? (
                          <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
                            <h3 className="text-sm font-semibold text-emerald-900">
                              Keputusan Akhir Moderator
                            </h3>
                            {detail.decisions.map((d) => (
                              <div
                                key={d.id}
                                className="mt-2 rounded-lg bg-white p-3 text-sm"
                              >
                                <p className="font-semibold text-slate-900">
                                  {d.decision}
                                </p>
                                {d.refundAmount != null && (
                                  <p className="text-xs text-slate-600">
                                    Nominal: {formatRupiah(d.refundAmount)}
                                  </p>
                                )}
                                {d.fileCourierClaim && (
                                  <p className="mt-1 text-xs font-medium text-emerald-700">
                                    Disertai klaim ganti rugi ke kurir (saldo
                                    penjual tidak dipotong).
                                  </p>
                                )}
                                <p className="mt-1 text-[11px] text-slate-400">
                                  Diputuskan pada {formatDateTime(d.decidedAt)}
                                </p>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-sm text-slate-500">
                            Belum ada keputusan akhir dari moderator.
                          </p>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            </section>
          </div>
        )}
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