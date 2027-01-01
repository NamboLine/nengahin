"use client";

import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

type DemoRole = "MODERATOR" | "BUYER" | "SELLER";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingRole, setLoadingRole] = useState<DemoRole | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  function getRedirectTarget(role: DemoRole) {
    if (nextPath && nextPath.startsWith("/")) {
      return nextPath;
    }
    if (role === "MODERATOR") return "/moderator";
    if (role === "SELLER") return "/seller";
    return "/buyer";
  }

  async function handleEmailLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || "Gagal masuk. Cek lagi email dan password kamu.");
      }

      router.push(getRedirectTarget(data.user.role));
      router.refresh();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Ada kendala saat mencoba masuk."
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleDemoLogin(role: DemoRole) {
    setLoadingRole(role);
    setErrorMsg(null);

    try {
      const res = await fetch("/api/auth/demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role }),
      });
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || "Login demo belum bisa dijalankan.");
      }

      router.push(getRedirectTarget(role));
      router.refresh();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Login demo gagal dijalankan."
      );
    } finally {
      setLoadingRole(null);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
        {/* Logo & Judul */}
        <div className="flex flex-col items-center text-center">
          <Image
            src="/logo-nengahin.png"
            alt="Logo NengahIn"
            width={56}
            height={56}
            className="h-14 w-14 object-contain"
          />
          <h1 className="mt-3 text-2xl font-bold tracking-tight text-[#0B3D78]">
            NengahIn
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Pusat Resolusi Sengketa
          </p>
        </div>

        {/* Pesan Error */}
        {errorMsg && (
          <div className="mt-5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
            {errorMsg}
          </div>
        )}

        {/* Form Login Email & Password */}
        <form onSubmit={handleEmailLogin} className="mt-6 space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Email
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="moderator@nengahin.demo"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-[#0A74C9]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Password
            </label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-[#0A74C9]"
            />
          </div>

          <button
            type="submit"
            disabled={loading || loadingRole !== null}
            className="w-full rounded-xl bg-[#0B3D78] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#082d59] disabled:opacity-50"
          >
            {loading ? "Sedang masuk..." : "Masuk"}
          </button>
        </form>

        {/* Pemisah */}
        <div className="my-6 flex items-center gap-3">
          <div className="h-px flex-1 bg-slate-200" />
          <span className="text-xs text-slate-400">atau masuk cepat (demo)</span>
          <div className="h-px flex-1 bg-slate-200" />
        </div>

        {/* Tombol 1-Klik Login Demo */}
        <div className="space-y-2.5">
          <button
            type="button"
            onClick={() => handleDemoLogin("MODERATOR")}
            disabled={loading || loadingRole !== null}
            className="w-full rounded-xl border border-[#0A74C9]/30 bg-blue-50/70 px-4 py-2.5 text-sm font-semibold text-[#0B3D78] transition hover:bg-blue-100/70 disabled:opacity-50"
          >
            {loadingRole === "MODERATOR"
              ? "Masuk sebagai Moderator..."
              : "Masuk sebagai Moderator"}
          </button>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => handleDemoLogin("BUYER")}
              disabled={loading || loadingRole !== null}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
            >
              {loadingRole === "BUYER" ? "Masuk..." : "Demo Pembeli"}
            </button>
            <button
              type="button"
              onClick={() => handleDemoLogin("SELLER")}
              disabled={loading || loadingRole !== null}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
            >
              {loadingRole === "SELLER" ? "Masuk..." : "Demo Penjual"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
          Memuat halaman masuk...
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}