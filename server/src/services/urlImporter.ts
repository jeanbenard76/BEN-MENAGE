import dns from 'node:dns/promises';
import net from 'node:net';
import {
  detectThermomixContent,
  parseFrenchIngredientLine,
  type ParsedIngredient,
} from './ingredientParser.js';

export interface ImportedRecipePreview {
  title: string;
  description: string;
  category: string;
  emoji: string;
  base_servings: number;
  prep_minutes: number;
  cook_minutes: number;
  steps: string;
  ingredients: ParsedIngredient[];
  is_thermomix: boolean;
  source: 'url' | 'cookidoo' | 'manual';
  source_url: string;
  external_id?: string | null;
  image_url: string;
  utensils: string;
  warning?: string;
}

function isBlockedIp(ip: string): boolean {
  const clean = ip.replace(/^\[|\]$/g, '').toLowerCase();
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map(Number);
    if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true; // CGNAT
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    return false;
  }
  if (net.isIPv6(clean)) {
    if (clean === '::1' || clean === '::' || clean.startsWith('fc') || clean.startsWith('fd') || clean.startsWith('fe80')) {
      return true;
    }
    if (clean.startsWith('::ffff:')) {
      return isBlockedIp(clean.slice(7));
    }
    return false;
  }
  return false;
}

function isBlockedHost(hostname: string): boolean {
  const lower = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (
    !lower ||
    lower === 'localhost' ||
    lower === '0.0.0.0' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    !lower.includes('.') // blocks single-label Docker service names like http://redis:6379
  ) {
    return true;
  }
  return isBlockedIp(lower);
}

async function assertSafeUrl(urlObj: URL): Promise<void> {
  if (urlObj.protocol !== 'http:' && urlObj.protocol !== 'https:') {
    throw new Error('Seules les URL http:// et https:// sont acceptées.');
  }
  if (isBlockedHost(urlObj.hostname)) {
    throw new Error('Adresse locale ou privée non autorisée.');
  }
  const cleanHost = urlObj.hostname.replace(/^\[|\]$/g, '');
  if (!net.isIP(cleanHost)) {
    try {
      const records = await dns.lookup(cleanHost, { all: true });
      if (records.some((r) => isBlockedIp(r.address))) {
        throw new Error('Adresse résolue vers un réseau privé non autorisée.');
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('non autorisée')) throw err;
      // Let fetch handle ENOTFOUND cleanly
    }
  }
}

const MAX_RESPONSE_BYTES = 3 * 1024 * 1024; // 3 MB cap

async function readTextWithLimit(res: Response, maxBytes: number): Promise<string> {
  const contentLen = Number(res.headers.get('content-length') || '0');
  if (contentLen > maxBytes) {
    throw new Error('La page distante est trop volumineuse (> 3 Mo).');
  }
  if (!res.body) return res.text();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        reader.cancel().catch(() => undefined);
        throw new Error('La page distante dépasse la limite de 3 Mo.');
      }
      chunks.push(value);
    }
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseIsoDurationMinutes(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return Math.max(0, Math.round(val));
  if (typeof val !== 'string') return 0;
  const m = val.trim().match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i);
  if (!m) {
    const plain = parseInt(val, 10);
    return Number.isFinite(plain) && plain > 0 ? plain : 0;
  }
  const days = Number(m[1] || 0);
  const hours = Number(m[2] || 0);
  const mins = Number(m[3] || 0);
  const secs = Number(m[4] || 0);
  return days * 1440 + hours * 60 + mins + Math.round(secs / 60);
}

function parseServings(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val) && val >= 1) return Math.min(24, Math.round(val));
  const str = Array.isArray(val) ? String(val[0] || '') : String(val || '');
  const m = str.match(/(\d+)/);
  if (!m) return 2;
  return Math.min(24, Math.max(1, parseInt(m[1], 10)));
}

function extractImageUrl(val: unknown): string {
  if (!val) return '';
  if (typeof val === 'string') return val;
  if (Array.isArray(val)) return extractImageUrl(val[0]);
  if (typeof val === 'object' && val !== null) {
    const obj = val as Record<string, unknown>;
    if (typeof obj.url === 'string') return obj.url;
  }
  return '';
}

function extractInstructions(val: unknown): string[] {
  if (!val) return [];
  if (typeof val === 'string') {
    return val
      .split(/\r?\n+/)
      .map((s) => decodeHtmlEntities(s))
      .filter(Boolean);
  }
  if (Array.isArray(val)) {
    const out: string[] = [];
    for (const item of val) {
      out.push(...extractInstructions(item));
    }
    return out;
  }
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    const out: string[] = [];
    if (obj.itemListElement) {
      if (typeof obj.name === 'string' && obj.name.trim()) {
        out.push(`— ${decodeHtmlEntities(obj.name)} —`);
      }
      out.push(...extractInstructions(obj.itemListElement));
      return out;
    }
    if (typeof obj.text === 'string') {
      const clean = decodeHtmlEntities(obj.text);
      if (clean) return [clean];
    }
    if (typeof obj.description === 'string') {
      const clean = decodeHtmlEntities(obj.description);
      if (clean) return [clean];
    }
    if (typeof obj.name === 'string') {
      const clean = decodeHtmlEntities(obj.name);
      if (clean) return [clean];
    }
  }
  return [];
}

/**
 * Fallback HTML step extractor for Cookidoo (#preparation-steps), Cookomix (WPRM),
 * Espace Recettes, Yummix and French recipe blogs when JSON-LD omits recipeInstructions.
 */
export function extractStepsFromHtml(html: string): string[] {
  const cleanHtml = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '');

  const extractListItems = (fragment: string): string[] => {
    const steps: string[] = [];
    const liRegex = /<li[^>]*>([\s\S]*?)<\/li>/gi;
    let m: RegExpExecArray | null;
    while ((m = liRegex.exec(fragment)) !== null) {
      const text = decodeHtmlEntities(m[1]).replace(/^\d+\s*[.):-]\s*/, '').trim();
      if (text.length >= 10) steps.push(text);
    }
    return steps;
  };

  // 1. Cookidoo / Espace Recettes / WPRM specific containers
  const containerPatterns = [
    /<(?:ol|ul|div|section)[^>]*(?:id|class)=["'][^"']*(?:preparation-steps|recipe-steps|steps-list|recipe-instructions|wprm-recipe-instructions|tasty-recipes-instructions|etapes)[^"']*["'][^>]*>([\s\S]*?)<\/(?:ol|ul|div|section)>/gi,
    /<(?:ol|ul|div)[^>]*itemprop=["']recipeInstructions["'][^>]*>([\s\S]*?)<\/(?:ol|ul|div)>/gi,
  ];
  for (const re of containerPatterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(cleanHtml)) !== null) {
      const items = extractListItems(m[1]);
      if (items.length > 0) return items;
      // Sometimes steps are <p> or <div> elements inside the container
      const pSteps: string[] = [];
      const pRe = /<(?:p|div)[^>]*>([\s\S]*?)<\/(?:p|div)>/gi;
      let pm: RegExpExecArray | null;
      while ((pm = pRe.exec(m[1])) !== null) {
        const t = decodeHtmlEntities(pm[1]).replace(/^\d+\s*[.):-]\s*/, '').trim();
        if (t.length >= 15) pSteps.push(t);
      }
      if (pSteps.length > 0) return pSteps;
    }
  }

  // 2. Individual WPRM / Microdata step nodes
  const singleStepPatterns = [
    /<(?:div|span|p|li)[^>]*class=["'][^"']*(?:wprm-recipe-instruction-text|preparation-step|recipe-step-text|step-description)[^"']*["'][^>]*>([\s\S]*?)<\/(?:div|span|p|li)>/gi,
    /<[^>]*itemprop=["']recipeInstructions["'][^>]*>([\s\S]*?)<\/[^>]+>/gi,
  ];
  for (const re of singleStepPatterns) {
    const out: string[] = [];
    let m: RegExpExecArray | null;
    while ((m = re.exec(cleanHtml)) !== null) {
      const t = decodeHtmlEntities(m[1]).replace(/^\d+\s*[.):-]\s*/, '').trim();
      if (t.length >= 12) out.push(t);
    }
    if (out.length > 0) return out;
  }

  // 3. Generic fallback: <ol> right after a "Préparation" / "Étapes" heading
  const headingOl = cleanHtml.match(
    /<h[1-4][^>]*>[^<]*(?:pr[ée]paration|[ée]tapes|instructions|r[ée]alisation)[^<]*<\/h[1-4]>[\s\S]{0,600}?<ol[^>]*>([\s\S]*?)<\/ol>/i
  );
  if (headingOl) {
    const items = extractListItems(headingOl[1]);
    if (items.length > 0) return items;
  }

  return [];
}

function isRecipeNode(node: unknown): node is Record<string, unknown> {
  if (!node || typeof node !== 'object') return false;
  const t = (node as Record<string, unknown>)['@type'];
  if (typeof t === 'string') return t.toLowerCase() === 'recipe' || t.toLowerCase().endsWith('/recipe');
  if (Array.isArray(t)) return t.some((x) => typeof x === 'string' && x.toLowerCase().includes('recipe'));
  return false;
}

function findRecipeJsonLd(html: string): Record<string, unknown> | null {
  const scriptRegex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;

  while ((match = scriptRegex.exec(html)) !== null) {
    const raw = match[1].trim();
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw);
      const queue: unknown[] = Array.isArray(parsed) ? [...parsed] : [parsed];
      while (queue.length > 0) {
        const node = queue.shift();
        if (isRecipeNode(node)) return node;
        if (node && typeof node === 'object') {
          const obj = node as Record<string, unknown>;
          if (Array.isArray(obj['@graph'])) {
            queue.push(...obj['@graph']);
          }
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks on the page
    }
  }
  return null;
}

function mapRecipeCategory(rawCategory: unknown, title: string): { category: string; emoji: string } {
  const hay = `${Array.isArray(rawCategory) ? rawCategory.join(' ') : String(rawCategory || '')} ${title}`.toLowerCase();
  if (/velouté|soupe|potage|bouillon/.test(hay)) return { category: 'Soupe', emoji: '🥣' };
  if (/dessert|gâteau|gateau|tarte sucr|crêpe|crepe|mousse|fondant|cookie|brioche|glace|compote/.test(hay))
    return { category: 'Dessert', emoji: '🍰' };
  if (/salade|bowl|poke/.test(hay)) return { category: 'Salade & Bowl', emoji: '🥗' };
  if (/gratin|quiche|four|lasagne|rôti|roti/.test(hay)) return { category: 'Four & Gratin', emoji: '🫕' };
  if (/pâte|spaghetti|risotto|riz|gnocchi|tagliatelle|nouille|penne/.test(hay))
    return { category: 'Pâtes & Riz', emoji: '🍝' };
  if (/végétarien|vegetarien|vegan|tofu|lentille|pois chiche/.test(hay))
    return { category: 'Végétarien', emoji: '🥬' };
  if (/wrap|pizza|sandwich|burger|express|rapide/.test(hay)) return { category: 'Rapide', emoji: '⚡' };
  return { category: 'Plat', emoji: '🍽️' };
}

export async function importRecipeFromUrl(rawUrl: string): Promise<ImportedRecipePreview> {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl.trim());
  } catch {
    throw new Error('URL invalide. Vérifie qu’elle commence bien par https://');
  }

  await assertSafeUrl(parsedUrl);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  let html: string;
  try {
    let currentUrl = parsedUrl;
    let res: Response | null = null;
    for (let hop = 0; hop < 5; hop++) {
      await assertSafeUrl(currentUrl);
      res = await fetch(currentUrl.toString(), {
        signal: controller.signal,
        redirect: 'manual',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.5',
        },
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) break;
        currentUrl = new URL(loc, currentUrl);
        continue;
      }
      break;
    }
    if (!res || !res.ok) {
      throw new Error(`Le site a répondu HTTP ${res?.status ?? 'inconnu'}.`);
    }
    html = await readTextWithLimit(res, MAX_RESPONSE_BYTES);
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(
        'Le site met trop de temps à répondre (timeout 12 s). Si tu es sur un réseau d’entreprise (proxy/pare-feu), utilise l’onglet « Coller du texte » en local — l’import par URL fonctionnera directement sur ton VPS.'
      );
    }
    const cause =
      err instanceof Error && 'cause' in err && err.cause && typeof err.cause === 'object'
        ? (err.cause as { code?: string; message?: string })
        : null;
    const code = cause?.code || '';
    if (code === 'UND_ERR_CONNECT_TIMEOUT' || code === 'ETIMEDOUT') {
      throw new Error(
        'Connexion sortante bloquée ou expirée (réseau/proxy local sur ce PC). Utilise l’onglet « Coller du texte » pour tester en local — sur ton VPS, l’accès direct à Cookidoo fonctionnera sans blocage.'
      );
    }
    if (code === 'ENOTFOUND') {
      throw new Error('Nom de domaine introuvable. Vérifie l’adresse URL.');
    }
    if (code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' || code === 'SELF_SIGNED_CERT_IN_CHAIN') {
      throw new Error(
        'Certificat SSL intercepté par un proxy local. Utilise « Coller du texte » sur ce PC, ou teste directement depuis ton VPS.'
      );
    }
    throw new Error(
      err instanceof Error
        ? `${err.message}${code ? ` (${code})` : ''}`
        : 'Impossible de récupérer cette page.'
    );
  } finally {
    clearTimeout(timeout);
  }

  const jsonLd = findRecipeJsonLd(html);
  if (!jsonLd) {
    throw new Error(
      'Aucune donnée structurée de recette (Schema.org) trouvée sur cette page. Essaie avec une page recette Cookidoo, Cookomix, Espace Recettes, Marmiton ou 750g.'
    );
  }

  const title = decodeHtmlEntities(String(jsonLd.name || 'Recette importée')).slice(0, 140);
  const description = decodeHtmlEntities(String(jsonLd.description || '')).slice(0, 400);
  const baseServings = parseServings(jsonLd.recipeYield);

  const prepMinutes = parseIsoDurationMinutes(jsonLd.prepTime);
  let cookMinutes = parseIsoDurationMinutes(jsonLd.cookTime);
  const totalMinutes = parseIsoDurationMinutes(jsonLd.totalTime);
  if (cookMinutes === 0 && totalMinutes > prepMinutes) {
    cookMinutes = totalMinutes - prepMinutes;
  }

  const rawIngredients = Array.isArray(jsonLd.recipeIngredient)
    ? jsonLd.recipeIngredient
    : Array.isArray(jsonLd.ingredients)
      ? jsonLd.ingredients
      : [];

  const ingredients: ParsedIngredient[] = rawIngredients
    .map((line) => parseFrenchIngredientLine(decodeHtmlEntities(String(line || ''))))
    .filter((i) => i.name.length > 0);

  let stepsArr = extractInstructions(jsonLd.recipeInstructions);
  if (stepsArr.length === 0) {
    stepsArr = extractStepsFromHtml(html);
  }
  const steps = stepsArr.join('\n');

  const isThermomix = detectThermomixContent(`${title} ${description} ${steps}`, parsedUrl.toString());
  const mapped = mapRecipeCategory(jsonLd.recipeCategory, title);

  const isCookidooPublic = parsedUrl.hostname.toLowerCase().includes('cookidoo');
  const warning =
    isCookidooPublic && stepsArr.length === 0
      ? 'Ingrédients récupérés ! Cookidoo masque parfois les étapes aux visiteurs non connectés : connecte ton compte Cookidoo dans Réglages pour importer aussi les étapes guidées automatiquement.'
      : undefined;

  return {
    title,
    description,
    category: mapped.category,
    emoji: isThermomix && mapped.emoji === '🍽️' ? '🍲' : mapped.emoji,
    base_servings: baseServings,
    prep_minutes: prepMinutes || 10,
    cook_minutes: cookMinutes,
    steps,
    ingredients,
    is_thermomix: isThermomix,
    source: 'url',
    source_url: parsedUrl.toString(),
    image_url: extractImageUrl(jsonLd.image),
    utensils: isThermomix ? 'Thermomix' : '',
    warning,
  };
}

/**
 * Extracts a Cookidoo recipe ID (e.g. "r728987") from a Cookidoo recipe URL if present.
 */
export function extractCookidooRecipeIdFromUrl(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl.trim());
    if (!u.hostname.toLowerCase().includes('cookidoo')) return null;
    const m = u.pathname.match(/\/(r\d+)(?:\/|$)/i);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

/**
 * Parses a pasted French recipe text (from Cookidoo, Cookomix, Marmiton, WhatsApp, etc.)
 * into a structured recipe preview (works 100% offline / behind any corporate proxy).
 */
export function parseRecipeFromText(
  rawText: string,
  overrideTitle?: string,
  overrideServings?: number
): ImportedRecipePreview {
  const lines = rawText
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.replace(/^[•▪▸\-*]+\s*/, '').trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) {
    throw new Error('Colle le texte d’une recette (titre, ingrédients, étapes).');
  }

  // Detect servings anywhere in the text (e.g. "4 personnes", "6 portions", "Pour 4")
  let detectedServings = overrideServings || 2;
  if (!overrideServings) {
    const srvMatch = rawText.match(
      /(?:pour\s+(\d{1,2})\b|(\d{1,2})\s*(?:personnes?|portions?|parts?|pers\.?))/i
    );
    if (srvMatch) {
      const n = parseInt(srvMatch[1] || srvMatch[2], 10);
      if (n >= 1 && n <= 24) detectedServings = n;
    }
  }

  // Detect prep / cook times
  let prepMinutes = 10;
  let cookMinutes = 20;
  const prepMatch = rawText.match(/pr[ée]paration\s*:?\s*(?:(\d+)\s*h\s*)?(\d+)\s*min/i);
  if (prepMatch) prepMinutes = Number(prepMatch[1] || 0) * 60 + Number(prepMatch[2] || 0);
  const cookMatch = rawText.match(/cuisson\s*:?\s*(?:(\d+)\s*h\s*)?(\d+)\s*min/i);
  if (cookMatch) cookMinutes = Number(cookMatch[1] || 0) * 60 + Number(cookMatch[2] || 0);

  let title = overrideTitle?.trim() || '';
  const ingLines: string[] = [];
  const stepLines: string[] = [];

  let section: 'header' | 'ingredients' | 'steps' | 'ignore' = 'header';

  for (const line of lines) {
    if (/^(?:ingr[ée]dients?(?:\s+de\s+la\s+recette|\s+pour\b.*)?|pour la recette)\s*:?$/i.test(line)) {
      section = 'ingredients';
      continue;
    }
    if (
      /^(?:pr[ée]paration(?:\s+(?:de\s+la\s+recette|\(.*?\)|au\s+thermomix|tm\d))?|[ée]tapes?(?:\s+de\s+pr[ée]paration)?|mode\s+de\s+pr[ée]paration|instructions?|recette|d[ée]roul[ée]|r[ée]alisation|marche\s+[àa]\s+suivre)\s*:?$/i.test(
        line
      )
    ) {
      section = 'steps';
      continue;
    }
    if (/^(?:ustensiles?|accessoires?|conseils?|astuces?|valeurs nutritionnelles?|informations?\s+nutritionnelles?)\s*:?$/i.test(line)) {
      section = 'ignore';
      continue;
    }

    const looksLikeStepLine =
      /^(?:[ée]tape\s*\d+\s*[:.-]?|\d+\s*[.)]\s+[A-ZÉÈÊÀÂÙÎÔŒ])/i.test(line) ||
      (/\b(?:thermomix|varoma|gobelet|spatule|sens\s+inverse|vitesse\s*\d|vit\.?\s*\d|bol\b|mixe[rz]|p[ée]trir|pr[ée]chauffe[rz]|faire\s+revenir|ajouter|verser|mettre|couper|hacher)\b/i.test(
        line
      ) &&
        line.length >= 25);

    if (section === 'header') {
      if (!title && !/^(?:pr[ée]paration|cuisson|temps|difficult[ée]|pour \d|\d+\s*pers)/i.test(line)) {
        title = line.slice(0, 140);
      } else if (looksLikeStepLine) {
        section = 'steps';
        const cleaned = line.replace(/^(?:[ée]tape\s*\d+\s*[:.-]?|\d+\s*[.)])\s*/i, '').trim();
        if (cleaned) stepLines.push(cleaned);
      } else if (/^\d|^½|^¼/.test(line) && line.length < 75) {
        // Looks like user pasted ingredients right away without an "Ingrédients" header
        section = 'ingredients';
        ingLines.push(line);
      }
    } else if (section === 'ingredients') {
      // Skip noise lines like "Pour 4 portions"
      if (/^(?:pour\s+\d|\d+\s*(?:portions?|personnes?))/i.test(line)) continue;
      // Switch to steps when encountering a numbered instruction or Thermomix action sentence
      if (looksLikeStepLine) {
        section = 'steps';
        const cleaned = line.replace(/^(?:[ée]tape\s*\d+\s*[:.-]?|\d+\s*[.)])\s*/i, '').trim();
        if (cleaned) stepLines.push(cleaned);
      } else {
        ingLines.push(line);
      }
    } else if (section === 'steps') {
      const cleaned = line.replace(/^(?:[ée]tape\s*\d+\s*[:.-]?|\d+\s*[.)])\s*/i, '').trim();
      if (cleaned) stepLines.push(cleaned);
    }
  }

  // Fallback if no explicit "Ingrédients" / "Préparation" headings were found
  if (ingLines.length === 0 && stepLines.length === 0 && lines.length > 1) {
    for (const line of lines.slice(1)) {
      if (line.length < 65 && (/^\d|^[½¼¾]|g\b|cl\b|ml\b|c\.\s*à/i.test(line))) {
        ingLines.push(line);
      } else {
        stepLines.push(line.replace(/^\d+[.)]\s*/, ''));
      }
    }
  }

  const ingredients = ingLines
    .map((l) => parseFrenchIngredientLine(l))
    .filter((i) => i.name.length > 0);

  const steps = stepLines.join('\n');
  const finalTitle = title || 'Recette collée';
  const isThermomix = detectThermomixContent(`${finalTitle} ${rawText}`);
  const mapped = mapRecipeCategory('', finalTitle);

  return {
    title: finalTitle,
    description: isThermomix ? 'Recette Thermomix importée par texte' : '',
    category: mapped.category,
    emoji: isThermomix && mapped.emoji === '🍽️' ? '🍲' : mapped.emoji,
    base_servings: detectedServings,
    prep_minutes: prepMinutes,
    cook_minutes: cookMinutes,
    steps,
    ingredients,
    is_thermomix: isThermomix,
    source: 'manual',
    source_url: '',
    image_url: '',
    utensils: isThermomix ? 'Thermomix' : '',
  };
}
