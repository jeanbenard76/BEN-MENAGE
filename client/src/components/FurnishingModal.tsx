import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  CornerDownRight,
  Heart,
  Image as ImageIcon,
  Link2,
  Loader2,
  Ruler,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import type {
  FurnishingCategory,
  FurnishingConstraint,
  FurnishingCornerSide,
  FurnishingItem,
  FurnishingStatus,
  Room,
} from '../types';
import { useModalBehavior } from '../utils/ui';

export const FURNISHING_CATEGORY_META: Record<
  FurnishingCategory,
  { label: string; emoji: string }
> = {
  canape: { label: 'Canapé', emoji: '🛋️' },
  fauteuil: { label: 'Fauteuil', emoji: '🪑' },
  table_basse: { label: 'Table basse', emoji: '🪵' },
  meuble_tv: { label: 'Meuble TV', emoji: '📺' },
  table: { label: 'Table à manger', emoji: '🍽️' },
  chaises: { label: 'Chaises', emoji: '💺' },
  rangement: { label: 'Rangement', emoji: '🗄️' },
  lit: { label: 'Lit & Chambre', emoji: '🛏️' },
  bureau: { label: 'Bureau', emoji: '💻' },
  luminaire: { label: 'Luminaire', emoji: '💡' },
  tapis: { label: 'Tapis', emoji: '🧶' },
  deco: { label: 'Déco & Autre', emoji: '🖼️' },
};

export const FURNISHING_STATUS_META: Record<
  FurnishingStatus,
  { label: string; emoji: string; pillClass: string }
> = {
  idea: {
    label: 'Repéré',
    emoji: '💡',
    pillClass: 'bg-[#F5F2EC] text-[#4C554F] border-[#E3DDD3]',
  },
  shortlist: {
    label: 'Shortlist',
    emoji: '⭐',
    pillClass: 'bg-[#FEF5E7] text-[#9A6012] border-[#F3D9A4]',
  },
  chosen: {
    label: 'Retenu',
    emoji: '✅',
    pillClass: 'bg-[#EEF5F1] text-[#24533E] border-[#BFE0CD]',
  },
  bought: {
    label: 'Acheté',
    emoji: '📦',
    pillClass: 'bg-[#EBF4FF] text-[#1E5288] border-[#C2DBF8]',
  },
  rejected: {
    label: 'Écarté',
    emoji: '✕',
    pillClass: 'bg-[#FDECEC] text-[#A83232] border-[#F5C2C2]',
  },
};

export const CORNER_SIDE_LABELS: Record<FurnishingCornerSide, string> = {
  '': 'Non précisé',
  gauche: 'Angle gauche',
  droite: 'Angle droit',
  reversible: 'Réversible',
  panoramique: 'Panoramique (U)',
};

interface FurnishingModalProps {
  item: FurnishingItem | null;
  defaultCategory?: FurnishingCategory;
  initialUrl?: string;
  rooms: Room[];
  constraints: Record<string, FurnishingConstraint>;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
  onDeleted?: (id: number) => Promise<void>;
}

function parseOptionalNum(raw: string): number | null {
  const cleaned = raw.trim().replace(/\s+/g, '').replace(',', '.');
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? n : null;
}

async function compressImageFileToDataUrl(file: File | Blob): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Impossible de lire cette image.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Format d’image non reconnu.'));
    el.src = dataUrl;
  });

  const maxSide = 760;
  let w = img.naturalWidth || img.width;
  let h = img.naturalHeight || img.height;
  if (w > maxSide || h > maxSide) {
    const ratio = Math.min(maxSide / w, maxSide / h);
    w = Math.max(1, Math.round(w * ratio));
    h = Math.max(1, Math.round(h * ratio));
  }

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  let out = canvas.toDataURL('image/jpeg', 0.8);
  if (out.length > 380000) {
    out = canvas.toDataURL('image/jpeg', 0.62);
  }
  return out;
}

export function FurnishingModal({
  item,
  defaultCategory = 'canape',
  initialUrl = '',
  rooms,
  constraints,
  onClose,
  onSaved,
  onDeleted,
}: FurnishingModalProps) {
  useModalBehavior(onClose);

  const defaultSalonRoom =
    rooms.find((r) => r.id === 'salon' || /salon|s[ée]jour/i.test(r.name))?.id || '';

  const [url, setUrl] = useState(item?.url || initialUrl || '');
  const [title, setTitle] = useState(item?.title || '');
  const [category, setCategory] = useState<FurnishingCategory>(item?.category || defaultCategory);
  const [roomId, setRoomId] = useState<string>(item ? item.room_id || '' : defaultSalonRoom);
  const [store, setStore] = useState(item?.store || '');
  const [imageUrl, setImageUrl] = useState(item?.image_url || '');
  const [price, setPrice] = useState(item?.price != null ? String(item.price) : '');
  const [lengthCm, setLengthCm] = useState(item?.length_cm != null ? String(item.length_cm) : '');
  const [depthCm, setDepthCm] = useState(item?.depth_cm != null ? String(item.depth_cm) : '');
  const [heightCm, setHeightCm] = useState(item?.height_cm != null ? String(item.height_cm) : '');
  const [isCorner, setIsCorner] = useState<boolean>(item?.is_corner ?? false);
  const [cornerSide, setCornerSide] = useState<FurnishingCornerSide>(item?.corner_side || '');
  const [colorMaterial, setColorMaterial] = useState(item?.color_material || '');
  const [status, setStatus] = useState<FurnishingStatus>(item?.status || 'idea');
  const [isFavorite, setIsFavorite] = useState<boolean>(item?.is_favorite ?? false);
  const [notes, setNotes] = useState(item?.notes || '');

  const [importing, setImporting] = useState(false);
  const [importNotice, setImportNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [imgBroken, setImgBroken] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const autoImportedRef = useRef(false);

  // If opened from quick URL paste bar with a fresh URL, trigger auto-import once automatically
  useEffect(() => {
    if (!item && initialUrl && !autoImportedRef.current) {
      autoImportedRef.current = true;
      void handleImportUrl(initialUrl);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialUrl, item]);

  async function handleImportUrl(targetUrl?: string) {
    const toFetch = (targetUrl ?? url).trim();
    if (!toFetch) {
      setError('Colle d’abord un lien produit à analyser.');
      return;
    }
    setImporting(true);
    setError('');
    setImportNotice('');
    try {
      const { preview } = await api.importFurnishingUrl(toFetch);
      setUrl(preview.url);
      if (preview.title && !title.trim()) setTitle(preview.title);
      if (preview.store) setStore(preview.store);
      if (preview.image_url) {
        setImageUrl(preview.image_url);
        setImgBroken(false);
      }
      if (preview.price != null && !price.trim()) setPrice(String(preview.price));
      if (preview.length_cm != null && !lengthCm.trim()) setLengthCm(String(preview.length_cm));
      if (preview.depth_cm != null && !depthCm.trim()) setDepthCm(String(preview.depth_cm));
      if (preview.height_cm != null && !heightCm.trim()) setHeightCm(String(preview.height_cm));
      if (preview.is_corner) {
        setIsCorner(true);
        if (preview.corner_side) setCornerSide(preview.corner_side);
      }
      if (preview.color_material && !colorMaterial.trim()) {
        setColorMaterial(preview.color_material);
      }
      if (preview.category && !item) {
        setCategory(preview.category);
      }
      if (preview.warning) {
        setImportNotice(preview.warning);
      } else {
        const found: string[] = [];
        if (preview.title) found.push('nom');
        if (preview.image_url) found.push('photo');
        if (preview.price != null) found.push('prix');
        if (preview.length_cm || preview.depth_cm || preview.height_cm) found.push('dimensions');
        setImportNotice(
          found.length > 0
            ? `Infos récupérées (${found.join(', ')}) — vérifie et complète si besoin !`
            : 'Lien analysé — complète les champs manquants ci-dessous.'
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la lecture du lien.');
    } finally {
      setImporting(false);
    }
  }

  async function handleFileSelected(file: File | undefined) {
    if (!file) return;
    setError('');
    try {
      const compressed = await compressImageFileToDataUrl(file);
      setImageUrl(compressed);
      setImgBroken(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible d’importer cette image.');
    }
  }

  async function handlePasteInModal(e: ClipboardEvent<HTMLDivElement>) {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const clipItem of Array.from(items)) {
      if (clipItem.type.startsWith('image/')) {
        const blob = clipItem.getAsFile();
        if (blob) {
          e.preventDefault();
          await handleFileSelected(blob);
          setImportNotice('Photo collée depuis le presse-papiers !');
          return;
        }
      }
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setError('Indique un nom pour ce modèle (ex. Canapé Lena 4 places).');
      return;
    }

    const cleanUrl = url.trim()
      ? /^https?:\/\//i.test(url.trim())
        ? url.trim()
        : `https://${url.trim()}`
      : '';

    setSaving(true);
    setError('');
    try {
      const payload = {
        title: title.trim(),
        category,
        room_id: roomId || null,
        url: cleanUrl,
        image_url: imageUrl.trim(),
        store: store.trim(),
        price: parseOptionalNum(price),
        length_cm: parseOptionalNum(lengthCm),
        depth_cm: parseOptionalNum(depthCm),
        height_cm: parseOptionalNum(heightCm),
        is_corner: isCorner,
        corner_side: isCorner ? cornerSide : ('' as FurnishingCornerSide),
        color_material: colorMaterial.trim(),
        status,
        is_favorite: isFavorite,
        notes: notes.trim(),
      };

      if (item) {
        await api.updateFurnishingItem(item.id, payload);
        await onSaved(`« ${payload.title} » mis à jour !`);
      } else {
        await api.createFurnishingItem(payload);
        await onSaved(`« ${payload.title} » ajouté à l’aménagement !`);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la sauvegarde');
    } finally {
      setSaving(false);
    }
  }

  const activeConstraint = constraints[category];
  const parsedL = parseOptionalNum(lengthCm);
  const parsedP = parseOptionalNum(depthCm);
  const parsedH = parseOptionalNum(heightCm);
  const parsedPrice = parseOptionalNum(price);

  const overWarnings: string[] = [];
  if (activeConstraint?.max_length_cm && parsedL && parsedL > activeConstraint.max_length_cm) {
    overWarnings.push(
      `Longueur +${Math.round((parsedL - activeConstraint.max_length_cm) * 10) / 10} cm au-dessus du max (${activeConstraint.max_length_cm} cm)`
    );
  }
  if (activeConstraint?.max_depth_cm && parsedP && parsedP > activeConstraint.max_depth_cm) {
    overWarnings.push(
      `Profondeur +${Math.round((parsedP - activeConstraint.max_depth_cm) * 10) / 10} cm au-dessus du max (${activeConstraint.max_depth_cm} cm)`
    );
  }
  if (activeConstraint?.max_height_cm && parsedH && parsedH > activeConstraint.max_height_cm) {
    overWarnings.push(
      `Hauteur +${Math.round((parsedH - activeConstraint.max_height_cm) * 10) / 10} cm au-dessus du max (${activeConstraint.max_height_cm} cm)`
    );
  }
  if (activeConstraint?.max_price && parsedPrice && parsedPrice > activeConstraint.max_price) {
    overWarnings.push(
      `Prix +${Math.round(parsedPrice - activeConstraint.max_price)} € au-dessus du budget max (${activeConstraint.max_price} €)`
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      onPaste={(e) => void handlePasteInModal(e)}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-[2px] p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-t-3xl sm:rounded-2xl border border-[#EAE4DC] shadow-2xl w-full max-w-2xl max-h-[93dvh] flex flex-col overflow-hidden pb-[env(safe-area-inset-bottom)]"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#F1ECE5] flex items-center justify-between gap-3">
          <div>
            <h2 className="font-serif-display text-lg sm:text-xl font-bold text-[#1F2421]">
              {item ? 'Modifier le repérage' : 'Ajouter un meuble / lien'}
            </h2>
            <p className="text-xs text-[#6B746E]">
              Colle un lien pour pré-remplir automatiquement, ou fais Ctrl+V pour coller une capture photo.
            </p>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setIsFavorite((v) => !v)}
              title={isFavorite ? 'Retirer des coups de cœur' : 'Marquer coup de cœur'}
              className={`p-2 rounded-xl transition cursor-pointer ${
                isFavorite
                  ? 'bg-[#FDECEC] text-[#C84B4B]'
                  : 'text-[#8A938D] hover:bg-[#FAF8F5] hover:text-[#C84B4B]'
              }`}
            >
              <Heart className="w-4 h-4" fill={isFavorite ? 'currentColor' : 'none'} />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer"
              className="p-2 rounded-xl text-[#5D6660] hover:bg-[#F5F2EC] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Form body */}
        <form id="furnishing-form" onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-4 flex-1">
          {error && (
            <div className="p-3 rounded-xl bg-[#FDECEC] border border-[#F5C2C2] text-[#B93838] text-xs font-medium">
              {error}
            </div>
          )}

          {importNotice && (
            <div className="p-3 rounded-xl bg-[#EEF5F1] border border-[#CFE4D8] text-[#24533E] text-xs font-medium flex items-start gap-2">
              <Sparkles className="w-4 h-4 shrink-0 mt-0.5 text-[#3D7A5E]" />
              <span>{importNotice}</span>
            </div>
          )}

          {/* Product URL + Smart Auto-fill */}
          <div className="p-3.5 rounded-2xl bg-[#FAF8F5] border border-[#EAE4DC] space-y-2">
            <label className="text-xs font-semibold text-[#3F4842] flex items-center gap-1.5">
              <Link2 className="w-3.5 h-3.5 text-[#3D7A5E]" />
              Lien de la fiche produit
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                inputMode="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://www.maisonsdumonde.com/..."
                className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-[#DDD6CC] bg-white text-sm focus:outline-none focus:border-[#3D7A5E]"
              />
              <button
                type="button"
                disabled={importing || !url.trim()}
                onClick={() => void handleImportUrl()}
                className="shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1F2421] hover:bg-[#3D7A5E] text-white text-xs font-semibold transition cursor-pointer disabled:opacity-45"
              >
                {importing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                {importing ? 'Analyse…' : 'Récupérer les infos'}
              </button>
            </div>
          </div>

          {/* Photo preview + upload / URL */}
          <div className="flex flex-col sm:flex-row items-start gap-3.5">
            <div className="w-full sm:w-36 h-28 rounded-xl border border-[#EAE4DC] bg-[#FAF8F5] overflow-hidden shrink-0 flex items-center justify-center relative">
              {imageUrl && !imgBroken ? (
                <>
                  <img
                    src={imageUrl}
                    alt={title || 'Aperçu'}
                    onError={() => setImgBroken(true)}
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setImageUrl('');
                      setImgBroken(false);
                    }}
                    title="Retirer la photo"
                    className="absolute top-1.5 right-1.5 p-1 rounded-full bg-black/60 text-white hover:bg-black/80 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </>
              ) : (
                <div className="text-center px-2 text-[#8A938D]">
                  <ImageIcon className="w-6 h-6 mx-auto mb-1 opacity-60" />
                  <span className="text-[10px] leading-tight block">
                    {imgBroken ? 'Photo bloquée par le site' : 'Aucune photo'}
                  </span>
                </div>
              )}
            </div>

            <div className="flex-1 w-full space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#3F4842] mb-1">
                    Nom du modèle *
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Ex. Canapé d’angle Lena velours beige"
                    className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm focus:outline-none focus:border-[#3D7A5E]"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#3F4842] mb-1">
                    Boutique / Marque
                  </label>
                  <input
                    type="text"
                    value={store}
                    onChange={(e) => setStore(e.target.value)}
                    placeholder="Ex. Bobochic, IKEA"
                    className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm focus:outline-none focus:border-[#3D7A5E]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={imageUrl.startsWith('data:image/') ? '' : imageUrl}
                  onChange={(e) => {
                    setImageUrl(e.target.value);
                    setImgBroken(false);
                  }}
                  placeholder={
                    imageUrl.startsWith('data:image/')
                      ? 'Photo importée (clique Importer pour remplacer)'
                      : 'URL d’une photo ou Ctrl+V une capture…'
                  }
                  className="flex-1 min-w-[160px] px-3 py-1.5 rounded-xl border border-[#DDD6CC] text-xs focus:outline-none focus:border-[#3D7A5E]"
                />
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handleFileSelected(e.target.files?.[0])}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#EEF5F1] hover:bg-[#DCECE3] text-[#24533E] text-xs font-semibold transition cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Photo
                </button>
              </div>
            </div>
          </div>

          {/* Core Specs: Price + Length + Depth + Height + Corner */}
          <div className="p-4 rounded-2xl bg-[#FAF8F5] border border-[#EAE4DC] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#1F2421] flex items-center gap-1.5">
                <Ruler className="w-3.5 h-3.5 text-[#3D7A5E]" />
                Prix, dimensions &amp; configuration
              </span>
              <span className="text-[11px] text-[#6B746E]">Dimensions en cm</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-[#4C554F] mb-1">
                  Prix (€)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="Ex. 1299"
                  className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] bg-white text-sm font-semibold focus:outline-none focus:border-[#3D7A5E]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#4C554F] mb-1">
                  Longueur (cm)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  value={lengthCm}
                  onChange={(e) => setLengthCm(e.target.value)}
                  placeholder="Ex. 245"
                  className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] bg-white text-sm font-semibold focus:outline-none focus:border-[#3D7A5E]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#4C554F] mb-1">
                  Profondeur (cm)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  value={depthCm}
                  onChange={(e) => setDepthCm(e.target.value)}
                  placeholder="Ex. 98"
                  className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] bg-white text-sm font-semibold focus:outline-none focus:border-[#3D7A5E]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#4C554F] mb-1">
                  Hauteur (cm)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  value={heightCm}
                  onChange={(e) => setHeightCm(e.target.value)}
                  placeholder="Ex. 82"
                  className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] bg-white text-sm font-semibold focus:outline-none focus:border-[#3D7A5E]"
                />
              </div>
            </div>

            {/* Angle ou pas */}
            <div className="pt-1 flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-[#4C554F] flex items-center gap-1 mr-1">
                <CornerDownRight className="w-3.5 h-3.5 text-[#3D7A5E]" />
                Angle :
              </span>
              <div className="inline-flex p-0.5 rounded-xl bg-white border border-[#DDD6CC]">
                <button
                  type="button"
                  onClick={() => {
                    setIsCorner(false);
                    setCornerSide('');
                  }}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    !isCorner
                      ? 'bg-[#1F2421] text-white'
                      : 'text-[#5D6660] hover:text-[#1F2421]'
                  }`}
                >
                  Non (droit)
                </button>
                <button
                  type="button"
                  onClick={() => setIsCorner(true)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    isCorner
                      ? 'bg-[#3D7A5E] text-white'
                      : 'text-[#5D6660] hover:text-[#1F2421]'
                  }`}
                >
                  Oui (d’angle)
                </button>
              </div>

              {isCorner && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {(['gauche', 'droite', 'reversible', 'panoramique'] as FurnishingCornerSide[]).map(
                    (side) => (
                      <button
                        key={side}
                        type="button"
                        onClick={() => setCornerSide(cornerSide === side ? '' : side)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                          cornerSide === side
                            ? 'bg-[#EEF5F1] border-[#3D7A5E] text-[#24533E]'
                            : 'bg-white border-[#E3DDD3] text-[#5D6660] hover:border-[#3D7A5E]'
                        }`}
                      >
                        {CORNER_SIDE_LABELS[side]}
                      </button>
                    )
                  )}
                </div>
              )}
            </div>

            {overWarnings.length > 0 && (
              <div className="p-2.5 rounded-xl bg-[#FEF5E7] border border-[#F3D9A4] text-[#9A5D12] text-xs space-y-0.5">
                <div className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  Attention aux contraintes de ton espace :
                </div>
                {overWarnings.map((w, i) => (
                  <div key={i} className="pl-5">
                    • {w}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Category, Room, Status, Color/Material */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#3F4842] mb-1">Catégorie</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as FurnishingCategory)}
                className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] bg-white text-sm focus:outline-none focus:border-[#3D7A5E]"
              >
                {(Object.keys(FURNISHING_CATEGORY_META) as FurnishingCategory[]).map((cat) => (
                  <option key={cat} value={cat}>
                    {FURNISHING_CATEGORY_META[cat].emoji} {FURNISHING_CATEGORY_META[cat].label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#3F4842] mb-1">Pièce</label>
              <select
                value={roomId}
                onChange={(e) => setRoomId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] bg-white text-sm focus:outline-none focus:border-[#3D7A5E]"
              >
                <option value="">Non précisée</option>
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#3F4842] mb-1">Statut</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as FurnishingStatus)}
                className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] bg-white text-sm focus:outline-none focus:border-[#3D7A5E]"
              >
                {(Object.keys(FURNISHING_STATUS_META) as FurnishingStatus[]).map((st) => (
                  <option key={st} value={st}>
                    {FURNISHING_STATUS_META[st].emoji} {FURNISHING_STATUS_META[st].label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#3F4842] mb-1">
              Matière &amp; couleur
            </label>
            <input
              type="text"
              value={colorMaterial}
              onChange={(e) => setColorMaterial(e.target.value)}
              placeholder="Ex. Velours côtelé beige, déhoussable, pieds chêne…"
              className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm focus:outline-none focus:border-[#3D7A5E]"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#3F4842] mb-1">
              Notes (points forts / faibles, livraison, confort…)
            </label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ex. Convertible coffre, livraison 4 semaines, super confortable en magasin…"
              className="w-full px-3 py-2 rounded-xl border border-[#DDD6CC] text-sm focus:outline-none focus:border-[#3D7A5E] resize-y"
            />
          </div>
        </form>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-[#F1ECE5] bg-[#FAF8F5]/80 flex items-center justify-between gap-2">
          <div>
            {item && onDeleted && (
              <button
                type="button"
                onClick={async () => {
                  if (!window.confirm(`Supprimer « ${item.title} » ?`)) return;
                  await onDeleted(item.id);
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-[#B93838] hover:bg-[#FDECEC] transition cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Supprimer
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-sm font-medium text-[#5D6660] hover:bg-[#EAE4DC] cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              form="furnishing-form"
              disabled={saving}
              className="px-5 py-2 rounded-xl text-sm font-semibold bg-[#3D7A5E] hover:bg-[#2E5F48] text-white transition cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Enregistrement…' : item ? 'Enregistrer' : 'Ajouter'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
