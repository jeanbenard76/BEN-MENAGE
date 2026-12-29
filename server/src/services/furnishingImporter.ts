import dns from 'node:dns/promises';
import net from 'node:net';

export interface ImportedFurnishingPreview {
  title: string;
  url: string;
  image_url: string;
  store: string;
  price: number | null;
  length_cm: number | null;
  depth_cm: number | null;
  height_cm: number | null;
  is_corner: boolean;
  corner_side: '' | 'gauche' | 'droite' | 'reversible' | 'panoramique';
  color_material: string;
  category: string;
  warning?: string;
}

function isBlockedIp(ip: string): boolean {
  const clean = ip.replace(/^\[|\]$/g, '').toLowerCase();
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map(Number);
    if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    return false;
  }
  if (net.isIPv6(clean)) {
    if (
      clean === '::1' ||
      clean === '::' ||
      clean.startsWith('fc') ||
      clean.startsWith('fd') ||
      clean.startsWith('fe80')
    ) {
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
    !lower.includes('.')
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
    }
  }
}

const MAX_RESPONSE_BYTES = 3 * 1024 * 1024;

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
        break;
      }
      chunks.push(value);
    }
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8');
}

function decodeHtml(str: string): string {
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\s+/g, ' ')
    .trim();
}

export function inferStoreFromUrl(urlStr: string): string {
  try {
    const u = new URL(urlStr);
    const host = u.hostname.replace(/^www\./i, '').toLowerCase();
    const known: Array<[string, string]> = [
      ['maisonsdumonde', 'Maisons du Monde'],
      ['ikea', 'IKEA'],
      ['laredoute', 'La Redoute'],
      ['bobochic', 'Bobochic'],
      ['nvgallery', 'NV Gallery'],
      ['miliboo', 'Miliboo'],
      ['conforama', 'Conforama'],
      ['but.fr', 'But'],
      ['habitat', 'Habitat'],
      ['boconcept', 'BoConcept'],
      ['alima', 'Alinea'],
      ['alinea', 'Alinea'],
      ['tikamoon', 'Tikamoon'],
      ['westwing', 'Westwing'],
      ['kavehome', 'Kave Home'],
      ['sklum', 'Sklum'],
      ['tediber', 'Tediber'],
      ['camif', 'Camif'],
      ['leroymerlin', 'Leroy Merlin'],
      ['castorama', 'Castorama'],
      ['made.com', 'Made.com'],
      ['drawer.fr', 'Drawer'],
      ['vente-unique', 'Vente-unique'],
      ['sweeek', 'Sweeek'],
      ['cdiscount', 'Cdiscount'],
      ['amazon', 'Amazon'],
      ['leboncoin', 'Leboncoin'],
      ['selency', 'Selency'],
      ['ampm', 'AM.PM'],
      ['roche-bobois', 'Roche Bobois'],
      ['poltronesofa', 'Poltronesofà'],
    ];
    for (const [needle, label] of known) {
      if (host.includes(needle)) return label;
    }
    const base = host.split('.')[0] || host;
    return base.charAt(0).toUpperCase() + base.slice(1);
  } catch {
    return '';
  }
}

function resolveMaybeRelativeUrl(candidate: string, baseUrl: URL): string {
  const c = candidate.trim();
  if (!c) return '';
  try {
    const resolved = new URL(c, baseUrl);
    if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
      return resolved.toString();
    }
  } catch {
    // ignore
  }
  return '';
}

function getMetaContent(html: string, names: string[]): string {
  const metaRegex = /<meta\s+[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = metaRegex.exec(html)) !== null) {
    const tag = m[0];
    const propMatch = tag.match(/(?:property|name|itemprop)\s*=\s*["']([^"']+)["']/i);
    if (!propMatch) continue;
    const key = propMatch[1].toLowerCase().trim();
    if (!names.includes(key)) continue;
    const contentMatch = tag.match(/content\s*=\s*["']([^"']*)["']/i);
    if (contentMatch && contentMatch[1].trim()) {
      return decodeHtml(contentMatch[1]);
    }
  }
  return '';
}

function parsePriceNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val) && val > 0 && val < 200000) {
    return Math.round(val * 100) / 100;
  }
  if (typeof val === 'string') {
    const cleaned = val
      .replace(/\s+/g, '')
      .replace(/€|eur/gi, '')
      .replace(/,(\d{1,2})$/, '.$1')
      .replace(/,/g, '');
    const n = parseFloat(cleaned);
    if (Number.isFinite(n) && n > 0 && n < 200000) {
      return Math.round(n * 100) / 100;
    }
  }
  return null;
}

function normalizeDimCm(raw: number, unit: string): number | null {
  if (!Number.isFinite(raw) || raw <= 0) return null;
  const u = unit.toLowerCase().trim();
  let cm = raw;
  if (u === 'mm') cm = raw / 10;
  else if (u === 'm') cm = raw * 100;
  if (cm < 5 || cm > 1000) return null;
  return Math.round(cm * 10) / 10;
}

function parseJsonLdProducts(html: string): Array<Record<string, unknown>> {
  const products: Array<Record<string, unknown>> = [];
  const regex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;

  const visit = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(visit);
      return;
    }
    const obj = node as Record<string, unknown>;
    const rawType = obj['@type'];
    const types = Array.isArray(rawType) ? rawType : rawType ? [rawType] : [];
    if (types.some((t) => typeof t === 'string' && /product/i.test(t))) {
      products.push(obj);
    }
    if (obj['@graph']) visit(obj['@graph']);
    if (obj.mainEntity) visit(obj.mainEntity);
  };

  while ((m = regex.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(m[1].trim());
      visit(parsed);
    } catch {
      // ignore malformed JSON-LD blocks
    }
  }
  return products;
}

function extractImageFromJsonLd(img: unknown): string {
  if (typeof img === 'string') return img;
  if (Array.isArray(img)) {
    for (const entry of img) {
      const found = extractImageFromJsonLd(entry);
      if (found) return found;
    }
  }
  if (img && typeof img === 'object') {
    const o = img as Record<string, unknown>;
    if (typeof o.url === 'string') return o.url;
    if (typeof o.contentUrl === 'string') return o.contentUrl;
  }
  return '';
}

function extractDimFromQuantitative(val: unknown): number | null {
  if (typeof val === 'number') return normalizeDimCm(val, 'cm');
  if (typeof val === 'string') {
    const m = val.match(/(\d+(?:[.,]\d+)?)\s*(cm|mm|m)?/i);
    if (m) return normalizeDimCm(parseFloat(m[1].replace(',', '.')), m[2] || 'cm');
  }
  if (val && typeof val === 'object') {
    const o = val as Record<string, unknown>;
    const num = parseFloat(String(o.value ?? '').replace(',', '.'));
    const unit = String(o.unitText || o.unitCode || 'cm');
    const normUnit = unit === 'CMT' ? 'cm' : unit === 'MMT' ? 'mm' : unit === 'MTR' ? 'm' : unit;
    return normalizeDimCm(num, normUnit);
  }
  return null;
}

function extractDimensionsFromText(text: string): {
  length_cm: number | null;
  depth_cm: number | null;
  height_cm: number | null;
} {
  let length_cm: number | null = null;
  let depth_cm: number | null = null;
  let height_cm: number | null = null;

  // Compact French notation: "L 245 x P 98 x H 82 cm" or "L245 x H82 x P98"
  const compactL = text.match(/\bL\.?\s*[:=]?\s*(\d{2,3}(?:[.,]\d+)?)\s*(cm)?\s*[x×]/i);
  const compactP = text.match(/\bP\.?\s*[:=]?\s*(\d{2,3}(?:[.,]\d+)?)\s*(cm)?/i);
  const compactH = text.match(/\bH\.?\s*[:=]?\s*(\d{2,3}(?:[.,]\d+)?)\s*(cm)?/i);
  if (compactL && (compactP || compactH)) {
    length_cm = normalizeDimCm(parseFloat(compactL[1].replace(',', '.')), 'cm');
    if (compactP) depth_cm = normalizeDimCm(parseFloat(compactP[1].replace(',', '.')), 'cm');
    if (compactH) height_cm = normalizeDimCm(parseFloat(compactH[1].replace(',', '.')), 'cm');
  }

  // Explicit labeled dimensions in French / English
  if (length_cm === null) {
    const m = text.match(
      /(?:longueur|largeur(?:\s+totale)?|width|length)\s*[:=\-]?\s*(\d{2,4}(?:[.,]\d+)?)\s*(cm|mm|m)\b/i
    );
    if (m) length_cm = normalizeDimCm(parseFloat(m[1].replace(',', '.')), m[2]);
  }
  if (depth_cm === null) {
    const m = text.match(
      /(?:profondeur(?:\s+totale|\s+d['’]assise)?|depth)\s*[:=\-]?\s*(\d{2,4}(?:[.,]\d+)?)\s*(cm|mm|m)\b/i
    );
    if (m) depth_cm = normalizeDimCm(parseFloat(m[1].replace(',', '.')), m[2]);
  }
  if (height_cm === null) {
    const m = text.match(
      /(?:hauteur(?:\s+totale)?|height)\s*[:=\-]?\s*(\d{2,4}(?:[.,]\d+)?)\s*(cm|mm|m)\b/i
    );
    if (m) height_cm = normalizeDimCm(parseFloat(m[1].replace(',', '.')), m[2]);
  }

  return { length_cm, depth_cm, height_cm };
}

function detectCategory(text: string): string {
  const lower = text.toLowerCase();
  if (/canap[ée]|sofa|banquette|m[ée]ridienne|convertible|clic[- ]?clac/.test(lower)) return 'canape';
  if (/fauteuil|pouf|chauffeuse/.test(lower)) return 'fauteuil';
  if (/table\s+basse|bout\s+de\s+canap/.test(lower)) return 'table_basse';
  if (/meuble\s+tv|banc\s+tv/.test(lower)) return 'meuble_tv';
  if (/table\s+[àa]\s+manger|table\s+extensible|table\s+ronde|table\s+rectangulaire/.test(lower))
    return 'table';
  if (/chaise|tabouret/.test(lower)) return 'chaises';
  if (/tapis/.test(lower)) return 'tapis';
  if (/lampe|suspension|lampadaire|applique|luminaire/.test(lower)) return 'luminaire';
  if (/biblioth[èe]que|buffet|commode|armoire|dressing|[ée]tag[èe]re|console|rangement/.test(lower))
    return 'rangement';
  if (/\blit\b|matelas|sommier|t[êe]te\s+de\s+lit|chevet/.test(lower)) return 'lit';
  if (/bureau|chaise\s+de\s+bureau/.test(lower)) return 'bureau';
  return 'canape';
}

function detectCorner(text: string): {
  is_corner: boolean;
  corner_side: '' | 'gauche' | 'droite' | 'reversible' | 'panoramique';
} {
  const lower = text.toLowerCase();
  const isCorner =
    /canap[ée]\s+d['’]angle|d['’]angle|angle\s+(?:droit|gauche|r[ée]versible)|m[ée]ridienne|panoramique|\ben\s+u\b|\ben\s+l\b/.test(
      lower
    );
  if (!isCorner) return { is_corner: false, corner_side: '' };
  if (/panoramique|\ben\s+u\b/.test(lower)) return { is_corner: true, corner_side: 'panoramique' };
  if (/r[ée]versible/.test(lower)) return { is_corner: true, corner_side: 'reversible' };
  if (/angle\s+(?:[àa]\s+)?gauche|m[ée]ridienne\s+(?:[àa]\s+)?gauche/.test(lower)) {
    return { is_corner: true, corner_side: 'gauche' };
  }
  if (/angle\s+(?:[àa]\s+)?droite?|m[ée]ridienne\s+(?:[àa]\s+)?droite?/.test(lower)) {
    return { is_corner: true, corner_side: 'droite' };
  }
  return { is_corner: true, corner_side: '' };
}

function detectColorMaterial(text: string): string {
  const lower = text.toLowerCase();
  const materials = [
    'velours côtelé',
    'velours cotele',
    'velours',
    'bouclette',
    'tissu bouclé',
    'tissu texturé',
    'lin',
    'cuir',
    'similicuir',
    'microfibre',
    'chenille',
    'tissu',
    'chêne',
    'noyer',
    'travertin',
    'marbre',
    'métal',
  ];
  const colors = [
    'beige',
    'écru',
    'ecru',
    'blanc cassé',
    'ivoire',
    'sable',
    'taupe',
    'terracotta',
    'rouille',
    'vert sauge',
    'vert forêt',
    'vert',
    'kaki',
    'gris clair',
    'gris anthracite',
    'gris',
    'bleu nuit',
    'bleu canard',
    'bleu',
    'marron',
    'cognac',
    'camel',
    'noir',
    'rose',
    'jaune moutarde',
  ];
  const foundMat = materials.find((m) => lower.includes(m));
  const foundCol = colors.find((c) => lower.includes(c));
  const parts = [foundMat, foundCol]
    .filter((p): p is string => Boolean(p))
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1));
  return parts.join(' · ');
}

export async function importFurnishingFromUrl(rawUrl: string): Promise<ImportedFurnishingPreview> {
  const normalized = /^https?:\/\//i.test(rawUrl.trim()) ? rawUrl.trim() : `https://${rawUrl.trim()}`;
  let urlObj: URL;
  try {
    urlObj = new URL(normalized);
  } catch {
    throw new Error('URL invalide. Vérifie le lien collé.');
  }

  await assertSafeUrl(urlObj);

  const fallbackStore = inferStoreFromUrl(urlObj.toString());
  const emptyPreview: ImportedFurnishingPreview = {
    title: '',
    url: urlObj.toString(),
    image_url: '',
    store: fallbackStore,
    price: null,
    length_cm: null,
    depth_cm: null,
    height_cm: null,
    is_corner: false,
    corner_side: '',
    color_material: '',
    category: 'canape',
  };

  let html = '';
  try {
    let currentUrl = urlObj;
    let res: Response | null = null;
    const maxRedirects = 5;

    for (let hop = 0; hop <= maxRedirects; hop++) {
      await assertSafeUrl(currentUrl);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 11000);
      try {
        res = await fetch(currentUrl.toString(), {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.5',
          },
        });
      } finally {
        clearTimeout(timer);
      }

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location || hop === maxRedirects) {
          throw new Error('Trop de redirections pour cette URL.');
        }
        currentUrl = new URL(location, currentUrl);
        continue;
      }
      break;
    }

    urlObj = currentUrl;

    if (!res || !res.ok) {
      return {
        ...emptyPreview,
        url: urlObj.toString(),
        warning: `Ce site a refusé la lecture automatique (HTTP ${res?.status ?? '?'}). Le lien et la boutique sont pré-remplis — tu peux compléter les infos et coller une photo ci-dessous.`,
      };
    }

    html = await readTextWithLimit(res, MAX_RESPONSE_BYTES);
  } catch (err) {
    if (err instanceof Error && err.message.includes('non autorisée')) throw err;
    return {
      ...emptyPreview,
      warning:
        'Impossible de lire automatiquement cette page (protection anti-bot ou délai dépassé). Le lien et la boutique sont pré-remplis — tu peux saisir les infos et coller une photo !',
    };
  }

  // Extract structured JSON-LD Product data first
  const products = parseJsonLdProducts(html);
  const prod = products[0];

  let title = '';
  let imageUrl = '';
  let price: number | null = null;
  let store = fallbackStore;
  let length_cm: number | null = null;
  let depth_cm: number | null = null;
  let height_cm: number | null = null;
  let description = '';

  if (prod) {
    if (typeof prod.name === 'string') title = decodeHtml(prod.name);
    if (typeof prod.description === 'string') description = decodeHtml(prod.description);
    imageUrl = extractImageFromJsonLd(prod.image);

    if (prod.brand && typeof prod.brand === 'object') {
      const b = (prod.brand as Record<string, unknown>).name;
      if (typeof b === 'string' && b.trim()) store = decodeHtml(b);
    } else if (typeof prod.brand === 'string' && prod.brand.trim()) {
      store = decodeHtml(prod.brand);
    }

    const offers = Array.isArray(prod.offers) ? prod.offers[0] : prod.offers;
    if (offers && typeof offers === 'object') {
      const o = offers as Record<string, unknown>;
      price = parsePriceNumber(o.price ?? o.lowPrice ?? o.highPrice);
    }

    length_cm = extractDimFromQuantitative(prod.width ?? prod.length);
    depth_cm = extractDimFromQuantitative(prod.depth);
    height_cm = extractDimFromQuantitative(prod.height);
  }

  // OpenGraph / Meta fallbacks
  if (!title) {
    title = getMetaContent(html, ['og:title', 'twitter:title']);
  }
  if (!title) {
    const tMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    if (tMatch) title = decodeHtml(tMatch[1]);
  }
  // Strip trailing " | Maisons du Monde" or " - IKEA"
  title = title.replace(/\s*[|\-–—]\s*(?:maisons du monde|ikea|la redoute|bobochic|miliboo|conforama|but|nv gallery|habitat|kave home|westwing|alinea|tikamoon|sklum).*$/i, '').trim();

  if (!imageUrl) {
    imageUrl = getMetaContent(html, ['og:image', 'og:image:secure_url', 'twitter:image', 'image']);
  }
  imageUrl = resolveMaybeRelativeUrl(imageUrl, urlObj);

  if (price === null) {
    const metaPrice = getMetaContent(html, [
      'product:price:amount',
      'og:price:amount',
      'price',
      'twitter:data1',
    ]);
    price = parsePriceNumber(metaPrice);
  }

  if (!description) {
    description = getMetaContent(html, ['og:description', 'description']);
  }

  // Strip scripts/styles for lightweight plain-text dimension scan
  const plainText = decodeHtml(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  );

  // Price fallback in plain text if still missing (only near price labels)
  if (price === null) {
    const pMatch = plainText.match(/(\d{1,2}\s?\d{3}(?:[.,]\d{2})?|\d{2,4}(?:[.,]\d{2})?)\s*€/);
    if (pMatch) price = parsePriceNumber(pMatch[1]);
  }

  // Dimensions extraction from title + description + page text
  const dimScan = extractDimensionsFromText(`${title} ${description} ${plainText.slice(0, 60000)}`);
  if (length_cm === null) length_cm = dimScan.length_cm;
  if (depth_cm === null) depth_cm = dimScan.depth_cm;
  if (height_cm === null) height_cm = dimScan.height_cm;

  const combinedText = `${title} ${description} ${urlObj.pathname.replace(/[-_/]/g, ' ')}`;
  const corner = detectCorner(combinedText);
  const category = detectCategory(combinedText);
  const color_material = detectColorMaterial(`${title} ${description}`);

  const warning =
    !title && !imageUrl && price === null
      ? 'Peu d’informations structurées trouvées sur cette page (possible protection anti-bot). Tu peux compléter manuellement et coller une photo !'
      : undefined;

  return {
    title: title.slice(0, 160),
    url: urlObj.toString(),
    image_url: imageUrl,
    store: (store || fallbackStore).slice(0, 80),
    price,
    length_cm,
    depth_cm,
    height_cm,
    is_corner: corner.is_corner,
    corner_side: corner.corner_side,
    color_material: color_material.slice(0, 120),
    category,
    warning,
  };
}
