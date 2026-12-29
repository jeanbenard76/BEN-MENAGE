import { useState, type FormEvent } from 'react';
import { CheckCircle2, Home, Sparkles, UserPlus } from 'lucide-react';
import { api } from '../api/client';
import type { User } from '../types';

interface SetupPageProps {
  onComplete: (user: User, householdName: string) => void;
}

export function SetupPage({ onComplete }: SetupPageProps) {
  const [householdName, setHouseholdName] = useState('Chez Ben');
  const [primaryName, setPrimaryName] = useState('Ben');
  const [primaryEmail, setPrimaryEmail] = useState('');
  const [primaryPassword, setPrimaryPassword] = useState('');

  const [includePartner, setIncludePartner] = useState(true);
  const [partnerName, setPartnerName] = useState('');
  const [partnerEmail, setPartnerEmail] = useState('');
  const [partnerPassword, setPartnerPassword] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const payload = {
        householdName: householdName.trim() || 'Chez Ben',
        primaryUser: {
          name: primaryName.trim(),
          email: primaryEmail.trim(),
          password: primaryPassword,
          avatarColor: '#3D7A5E',
        },
        partnerUser: includePartner
          ? {
              name: partnerName.trim(),
              email: partnerEmail.trim(),
              password: partnerPassword,
              avatarColor: '#D97742',
            }
          : null,
      };
      const res = await api.setup(payload);
      onComplete(res.user, payload.householdName);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la configuration');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-[100dvh] bg-[#FAF8F5] flex items-center justify-center p-4 py-10">
      <div className="w-full max-w-xl">
        <div className="text-center mb-6">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-[#3D7A5E] text-white shadow-md mb-3">
            <Home className="w-7 h-7" />
          </div>
          <h1 className="font-serif-display text-3xl font-bold text-[#1F2421]">
            Bienvenue sur Ben’Ménage
          </h1>
          <p className="text-sm text-[#5D6660] mt-1.5 max-w-md mx-auto">
            Première mise en route : créez vos accès personnels. Votre appartement, vos 45+ tâches
            ménagères et vos essentiels sont déjà prêts !
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="bg-white rounded-2xl border border-[#EAE4DC] shadow-sm p-6 sm:p-7 space-y-5"
        >
          {error && (
            <div className="p-3.5 rounded-xl bg-[#FDECEC] text-[#B93838] text-sm font-medium">
              {error}
            </div>
          )}

          {/* Household name */}
          <div>
            <label className="block text-xs font-semibold text-[#4C554F] mb-1">
              Nom de votre foyer
            </label>
            <input
              type="text"
              value={householdName}
              onChange={(e) => setHouseholdName(e.target.value)}
              placeholder="Ex. Chez Ben & Camille"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#DDD6CC] text-sm focus:outline-none focus:border-[#3D7A5E] focus:ring-2 focus:ring-[#3D7A5E]/15"
              required
            />
          </div>

          {/* Primary user */}
          <div className="p-4 rounded-xl bg-[#FAF8F5] border border-[#EAE4DC] space-y-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-[#1F2421]">
              <span className="w-6 h-6 rounded-full bg-[#3D7A5E] text-white text-xs flex items-center justify-center font-bold">
                1
              </span>
              Ton compte principal
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#5D6660] mb-1">Prénom</label>
                <input
                  type="text"
                  value={primaryName}
                  onChange={(e) => setPrimaryName(e.target.value)}
                  placeholder="Ben"
                  className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] bg-white text-sm"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5D6660] mb-1">
                  Email (pour les rappels)
                </label>
                <input
                  type="email"
                  value={primaryEmail}
                  onChange={(e) => setPrimaryEmail(e.target.value)}
                  placeholder="ben@exemple.fr"
                  className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] bg-white text-sm"
                  required
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5D6660] mb-1">
                Mot de passe (6 caractères min.)
              </label>
              <input
                type="password"
                minLength={6}
                value={primaryPassword}
                onChange={(e) => setPrimaryPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] bg-white text-sm"
                required
              />
            </div>
          </div>

          {/* Partner toggle */}
          <div className="p-4 rounded-xl bg-[#FAF8F5] border border-[#EAE4DC] space-y-3">
            <label className="flex items-center justify-between cursor-pointer">
              <span className="flex items-center gap-2 text-sm font-semibold text-[#1F2421]">
                <span className="w-6 h-6 rounded-full bg-[#D97742] text-white text-xs flex items-center justify-center font-bold">
                  2
                </span>
                Compte de ta conjointe
              </span>
              <span className="inline-flex items-center gap-2 text-xs font-medium text-[#5D6660]">
                <input
                  type="checkbox"
                  checked={includePartner}
                  onChange={(e) => setIncludePartner(e.target.checked)}
                  className="w-4 h-4 accent-[#3D7A5E]"
                />
                Créer maintenant
              </span>
            </label>

            {includePartner ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#5D6660] mb-1">Prénom</label>
                    <input
                      type="text"
                      value={partnerName}
                      onChange={(e) => setPartnerName(e.target.value)}
                      placeholder="Ex. Marie, Camille..."
                      className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] bg-white text-sm"
                      required={includePartner}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#5D6660] mb-1">
                      Email (pour les rappels)
                    </label>
                    <input
                      type="email"
                      value={partnerEmail}
                      onChange={(e) => setPartnerEmail(e.target.value)}
                      placeholder="conjointe@exemple.fr"
                      className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] bg-white text-sm"
                      required={includePartner}
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5D6660] mb-1">
                    Mot de passe (6 caractères min.)
                  </label>
                  <input
                    type="password"
                    minLength={6}
                    value={partnerPassword}
                    onChange={(e) => setPartnerPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] bg-white text-sm"
                    required={includePartner}
                  />
                </div>
              </>
            ) : (
              <p className="text-xs text-[#6B746E] flex items-center gap-1.5">
                <UserPlus className="w-3.5 h-3.5" />
                Tu pourras ajouter son compte à tout moment dans Paramètres &gt; Membres du foyer.
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3 rounded-xl bg-[#3D7A5E] hover:bg-[#2E5F48] text-white font-semibold text-sm transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <Sparkles className="w-4 h-4" />
            {submitting ? 'Préparation de votre maison...' : 'Démarrer Ben’Ménage'}
          </button>

          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] text-[#7A837D] pt-1">
            <span className="inline-flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#3D7A5E]" />
              Plan interactif intégré
            </span>
            <span className="inline-flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#3D7A5E]" />
              Données stockées en local (SQLite)
            </span>
          </div>
        </form>
      </div>
    </div>
  );
}
