import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, Home, Lock } from 'lucide-react';
import { api } from '../api/client';
import type { User } from '../types';

interface LoginPageProps {
  householdName: string;
  onSuccess: (user: User) => void;
}

export function LoginPage({ householdName, onSuccess }: LoginPageProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api.login(email.trim(), password);
      onSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Connexion impossible');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-[100dvh] bg-[#FAF8F5] flex items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <div className="text-center mb-7">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-[#3D7A5E] text-white shadow-md mb-3">
            <Home className="w-7 h-7" />
          </div>
          <h1 className="font-serif-display text-3xl font-bold text-[#1F2421]">Ben’Ménage</h1>
          <p className="text-sm text-[#6B746E] mt-1">{householdName}</p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="bg-white rounded-2xl border border-[#EAE4DC] shadow-sm p-6 space-y-4"
        >
          {error && (
            <div className="p-3 rounded-xl bg-[#FDECEC] text-[#B93838] text-xs font-medium">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[#4C554F] mb-1">
              Adresse email
            </label>
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="toi@exemple.fr"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDD6CC] text-sm focus:outline-none focus:border-[#3D7A5E] focus:ring-2 focus:ring-[#3D7A5E]/15"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#4C554F] mb-1">
              Mot de passe
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3.5 pr-11 py-2.5 rounded-xl border border-[#DDD6CC] text-sm focus:outline-none focus:border-[#3D7A5E] focus:ring-2 focus:ring-[#3D7A5E]/15"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg flex items-center justify-center text-[#7A837D] hover:text-[#1F2421] cursor-pointer"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-xl bg-[#3D7A5E] hover:bg-[#2E5F48] text-white font-semibold text-sm transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <Lock className="w-4 h-4" />
            {loading ? 'Connexion...' : 'Se connecter'}
          </button>
        </form>
      </div>
    </div>
  );
}
