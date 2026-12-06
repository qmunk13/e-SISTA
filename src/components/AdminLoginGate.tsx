import { useState, type FormEvent } from 'react';
import { ArrowLeft, Eye, EyeOff, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import {
  loginAdmin,
  setAdminBearerToken,
  setupInitialAdmin,
  type AdminAuthStatus,
} from '../lib/api.ts';

interface AdminLoginGateProps {
  authStatus: AdminAuthStatus;
  onSuccess: () => Promise<void>;
  onBackToBooth: () => void;
}

export function AdminLoginGate({
  authStatus,
  onSuccess,
  onBackToBooth,
}: AdminLoginGateProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const isFirstRunSetup = !authStatus.configured;
  const isSheetUsersAuth = authStatus.source === 'sheet_users';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (isFirstRunSetup) {
      if (password.trim().length < 6) {
        setErrorMsg('Kata sandi admin minimal 6 karakter.');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg('Konfirmasi kata sandi tidak cocok.');
        return;
      }
    } else if (!password.trim()) {
      setErrorMsg('Masukkan kata sandi admin.');
      return;
    }

    setSubmitting(true);
    try {
      const result = isFirstRunSetup
        ? await setupInitialAdmin(password)
        : await loginAdmin(password, username);
      setAdminBearerToken(result.token);
      await onSuccess();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal masuk ke Dashboard Admin.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[68vh] flex items-center justify-center px-2 py-8">
      <div className="w-full max-w-md bg-white border border-slate-200/90 rounded-2xl shadow-[0_8px_30px_rgba(15,23,42,0.06)] p-6 sm:p-8 space-y-6">
        <div className="space-y-3 text-center">
          <div className="w-12 h-12 rounded-2xl bg-teal-50 border border-teal-100 text-teal-700 flex items-center justify-center mx-auto">
            {isFirstRunSetup ? (
              <KeyRound className="w-6 h-6" />
            ) : (
              <Lock className="w-6 h-6" />
            )}
          </div>
          <div className="space-y-1">
            <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">
              {isFirstRunSetup
                ? 'Buat Kata Sandi'
                : 'Masuk Dashboard Admin'}
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              {isFirstRunSetup
                ? 'Buat kata sandi awal.'
                : isSheetUsersAuth
                ? 'Rombongan Belajar Karang Taruna Kecamatan Tambora'
                : 'Masukkan sandi.'}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {!isFirstRunSetup && isSheetUsersAuth && (
            <div className="space-y-1.5">
              <label
                htmlFor="admin-username-input"
                className="block text-xs font-semibold text-slate-700"
              >
                Username <span className="font-normal text-slate-400"></span>
              </label>
              <input
                id="admin-username-input"
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  setErrorMsg('');
                }}
                placeholder=""
                className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
            </div>
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="admin-password-input"
              className="block text-xs font-semibold text-slate-700"
            >
              {isFirstRunSetup ? 'Kata Sandi Baru (min. 6 karakter)' : 'Kata Sandi Admin'}
            </label>
            <div className="relative">
              <input
                id="admin-password-input"
                type={showPassword ? 'text' : 'password'}
                autoFocus
                autoComplete="current-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setErrorMsg('');
                }}
                placeholder={
                  isSheetUsersAuth
                    ? 'Masukkan password...'
                    : 'Masukkan kata sandi...'
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 pr-11 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                aria-label={showPassword ? 'Sembunyikan sandi' : 'Lihat sandi'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {isFirstRunSetup && (
            <div className="space-y-1.5">
              <label
                htmlFor="admin-password-confirm"
                className="block text-xs font-semibold text-slate-700"
              >
                Ulangi Kata Sandi
              </label>
              <input
                id="admin-password-confirm"
                type={showPassword ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  setErrorMsg('');
                }}
                placeholder="Ketik ulang kata sandi..."
                className="w-full rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs sm:text-sm text-red-800">
              {errorMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>
              {submitting
                ? 'Memverifikasi...'
                : isFirstRunSetup
                ? 'Simpan Sandi & Masuk Admin'
                : 'Masuk Dashboard Admin'}
            </span>
          </button>
        </form>

        <div className="pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
          <button
            type="button"
            onClick={onBackToBooth}
            className="inline-flex items-center gap-1.5 font-medium text-teal-700 hover:text-teal-800 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Kembali ke Bilik E-Voting</span>
          </button>
          <span>Bilik tetap terbuka tanpa login</span>
        </div>
      </div>
    </div>
  );
}
