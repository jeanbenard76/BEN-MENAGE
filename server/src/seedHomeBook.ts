import type Database from 'better-sqlite3';
import { addDays, getTodayDateStr } from './utils/dates.js';

export function seedHomeBookIfEmpty(db: Database.Database): void {
  const nowIso = new Date().toISOString();
  const today = getTodayDateStr();

  // 1. Seed important deadlines & warranties
  const deadlineCount = (
    db.prepare('SELECT COUNT(*) as c FROM home_deadlines').get() as { c: number }
  ).c;

  if (deadlineCount === 0) {
    const insertDeadline = db.prepare(`
      INSERT INTO home_deadlines (
        title, category, due_date, recurrence_months, remind_days_before,
        email_reminder_enabled, provider, reference, amount, notes,
        completed, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, 0, ?, ?)
    `);

    const starters = [
      {
        title: 'Fin de garantie Thermomix',
        category: 'garantie',
        due_date: addDays(today, 730),
        recurrence_months: 0,
        remind_days_before: 30,
        provider: 'Vorwerk',
        reference: 'À compléter (n° de série / facture)',
        amount: '',
        notes: 'Pense à ajuster la date exacte dès réception du Thermomix.',
      },
      {
        title: 'Assurance habitation (échéance annuelle)',
        category: 'assurance',
        due_date: addDays(today, 180),
        recurrence_months: 12,
        remind_days_before: 30,
        provider: 'À compléter',
        reference: '',
        amount: '',
        notes: 'Vérifier les garanties, le tarif et la possibilité de renégocier (loi Hamon).',
      },
      {
        title: 'Entretien annuel climatisation / VMC',
        category: 'logement',
        due_date: addDays(today, 120),
        recurrence_months: 12,
        remind_days_before: 30,
        provider: '',
        reference: '',
        amount: '',
        notes: 'Conserver l’attestation d’entretien pour le bailleur / l’assurance.',
      },
      {
        title: 'Relevé & vérification compteurs (eau, électricité)',
        category: 'logement',
        due_date: addDays(today, 60),
        recurrence_months: 6,
        remind_days_before: 7,
        provider: '',
        reference: '',
        amount: '',
        notes: 'Comparer avec les mensualités pour éviter une mauvaise surprise de régularisation.',
      },
      {
        title: 'Vérifier validité passeports & cartes d’identité',
        category: 'admin',
        due_date: addDays(today, 240),
        recurrence_months: 12,
        remind_days_before: 60,
        provider: 'Mairie / ANTS',
        reference: '',
        amount: '',
        notes: 'Anticiper 2 à 3 mois avant les vacances si un titre approche de sa date limite.',
      },
    ];

    const tx = db.transaction(() => {
      for (const d of starters) {
        insertDeadline.run(
          d.title,
          d.category,
          d.due_date,
          d.recurrence_months,
          d.remind_days_before,
          d.provider,
          d.reference,
          d.amount,
          d.notes,
          nowIso,
          nowIso
        );
      }
    });
    tx();
  }

  // 2. Seed practical apartment info cards
  const noteCount = (db.prepare('SELECT COUNT(*) as c FROM home_notes').get() as { c: number }).c;
  if (noteCount === 0) {
    const insertNote = db.prepare(`
      INSERT INTO home_notes (title, category, value, details, pinned, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    const notes = [
      {
        title: 'Wi-Fi de l’appartement',
        category: 'acces',
        value: 'Nom réseau + clé à compléter',
        details: 'Pratique à copier-coller ou partager quand des amis viennent à la maison.',
        pinned: 1,
      },
      {
        title: 'Syndic / Propriétaire / Agence',
        category: 'contacts',
        value: 'Téléphone / Email à compléter',
        details: 'Nom du contact, numéro d’astreinte urgence dégât des eaux / serrurerie.',
        pinned: 1,
      },
      {
        title: 'Digicode, Badges & Locaux communs',
        category: 'acces',
        value: 'Codes à compléter',
        details: 'Code porte immeuble, local vélos, local poubelles, numéro de boîte aux lettres / place parking.',
        pinned: 0,
      },
      {
        title: 'Références appareils & consommables',
        category: 'equipements',
        value: 'Réf. filtres / sacs / ampoules',
        details: 'Modèles : Lave-linge, Lave-vaisselle, Sèche-linge, Thermomix, sacs aspirateur, culots d’ampoules (E27/GU10...).',
        pinned: 0,
      },
      {
        title: 'Dimensions utiles de l’appartement',
        category: 'dimensions',
        value: 'Lit, fenêtres, balcon…',
        details: 'Taille matelas & couette (ex. 160x200 / 240x220), hauteur baies vitrées, dimensions meubles.',
        pinned: 0,
      },
    ];

    const tx = db.transaction(() => {
      for (const n of notes) {
        insertNote.run(n.title, n.category, n.value, n.details, n.pinned, nowIso);
      }
    });
    tx();
  }

  // 3. Seed 3 reusable everyday checklists
  const checklistCount = (
    db.prepare('SELECT COUNT(*) as c FROM checklists').get() as { c: number }
  ).c;
  if (checklistCount === 0) {
    const insertCl = db.prepare(`
      INSERT INTO checklists (title, emoji, description, sort_order, created_at)
      VALUES (?, ?, ?, ?, ?)
    `);
    const insertItem = db.prepare(`
      INSERT INTO checklist_items (checklist_id, label, section, checked, sort_order)
      VALUES (?, ?, ?, 0, ?)
    `);

    const templates = [
      {
        title: 'Départ vacances — Fermer l’appartement',
        emoji: '✈️',
        description: 'Pour partir l’esprit tranquille et retrouver un appartement nickel au retour.',
        items: [
          { section: 'Cuisine & Frigo', label: 'Vider le frigo des produits périssables' },
          { section: 'Cuisine & Frigo', label: 'Sortir toutes les poubelles (cuisine, tri, SdB, WC)' },
          { section: 'Cuisine & Frigo', label: 'Vider le lave-vaisselle et laisser la porte entrouverte' },
          { section: 'Cuisine & Frigo', label: 'Débrancher le petit électroménager (cafetière, grille-pain, Thermomix)' },
          { section: 'Appartement', label: 'Vider le lave-linge et laisser le hublot entrouvert' },
          { section: 'Appartement', label: 'Couper l’arrivée d’eau principale (si absence > 4 jours)' },
          { section: 'Appartement', label: 'Couper / baisser le chauffage ou la climatisation' },
          { section: 'Plantes & Balcon', label: 'Arroser généreusement les plantes d’intérieur et du balcon' },
          { section: 'Plantes & Balcon', label: 'Rentrer ou sécuriser ce qui craint le vent sur le balcon' },
          { section: 'Sécurité', label: 'Fermer toutes les fenêtres, baies vitrées et volets' },
          { section: 'Sécurité', label: 'Vérifier que toutes les lumières sont éteintes' },
          { section: 'Sécurité', label: 'Verrouiller la porte d’entrée à double tour' },
        ],
      },
      {
        title: 'Valise week-end à deux',
        emoji: '🧳',
        description: 'Les indispensables à ne pas oublier avant de partir en week-end ou en voyage.',
        items: [
          { section: 'Papiers & Tech', label: 'Cartes d’identité / Passeports / Permis / Carte Vitale' },
          { section: 'Papiers & Tech', label: 'Billets, réservations & moyens de paiement' },
          { section: 'Papiers & Tech', label: 'Chargeurs téléphones, batterie externe & écouteurs' },
          { section: 'Papiers & Tech', label: 'Clés de l’appartement & lunettes de soleil' },
          { section: 'Trousse de toilette', label: 'Brosses à dents, dentifrice, déodorant & parfum' },
          { section: 'Trousse de toilette', label: 'Crème visage / solaire, lentilles / lunettes' },
          { section: 'Trousse de toilette', label: 'Petite pharmacie (paracétamol, pansements, traitements)' },
          { section: 'Vêtements', label: 'Sous-vêtements, chaussettes & pyjamas' },
          { section: 'Vêtements', label: 'Tenues du jour + tenue soirée + veste pluie / pull' },
          { section: 'Vêtements', label: 'Chaussures confortables & maillot de bain si besoin' },
          { section: 'Pratique', label: 'Gourde & sac pour le linge sale' },
        ],
      },
      {
        title: 'Avant de recevoir des invités',
        emoji: '🥂',
        description: 'Tour express de 20 minutes avant l’arrivée des amis ou de la famille.',
        items: [
          { section: 'Cuisine & Boissons', label: 'Mettre boissons au frais & vérifier le stock de glaçons' },
          { section: 'Cuisine & Boissons', label: 'Vider le lave-vaisselle et la poubelle de la cuisine' },
          { section: 'Séjour & Entrée', label: 'Coup d’aspirateur express entrée + salon / salle à manger' },
          { section: 'Séjour & Entrée', label: 'Faire de la place dans le placard d’entrée (manteaux & chaussures)' },
          { section: 'Séjour & Entrée', label: 'Dégager la table à manger & la table basse' },
          { section: 'Salle de bain & WC', label: 'Mettre une serviette propre à mains & vérifier le savon' },
          { section: 'Salle de bain & WC', label: 'Vérifier le rouleau de papier toilette (+ 1 de réserve)' },
          { section: 'Ambiance', label: 'Préparer la playlist, l’éclairage doux & aérer 5 min' },
        ],
      },
    ];

    const tx = db.transaction(() => {
      templates.forEach((tpl, idx) => {
        const info = insertCl.run(tpl.title, tpl.emoji, tpl.description, idx + 1, nowIso);
        const clId = Number(info.lastInsertRowid);
        tpl.items.forEach((it, i) => {
          insertItem.run(clId, it.label, it.section, i + 1);
        });
      });
    });
    tx();
  }
}
