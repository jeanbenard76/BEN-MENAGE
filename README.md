# Ben'Ménage 🏡

Application web auto-hébergée (Docker + SQLite) pour gérer la maison à deux :
- **Plan interactif de l'appartement** avec état de propreté visuel pièce par pièce (Cuisine, Salon & Salle à manger, Balcon, Entrée, Couloir, Bureau, Chambre, Salle de bain, WC + Maison & Général)
- **Tâches ménagères & d'entretien pré-configurées** (~48 tâches réalistes : ménage, lave-vaisselle, lave-linge, sèche-linge, VMC/clim, plantes, literie...) avec délais personnalisables, validation en 1 clic et report `+2j`
- **Historique** : journal chronologique *qui a fait quoi* (filtrable par période, membre ou pièce) et vue du dernier passage par tâche
- **Recettes, Menus & Thermomix / Cookidoo** : 19 recettes pré-enregistrées (dont 3 recettes Thermomix) + ajout/édition, adaptation automatique des quantités au nombre de personnes, **import universel par URL** (Cookidoo, Cookomix, Espace Recettes, Marmiton…), **connexion directe au compte Cookidoo** (recherche catalogue, « Ma semaine », collections & synchro liste de courses) et **export Schema.org JSON-LD** compatible *Cookidoo → Mes créations*
- **Listes de courses intelligentes** multi-listes avec détection automatique du rayon de supermarché, copie texte, et interface mobile/PWA installable sur l'écran d'accueil
- **Stocks & produits essentiels** liés aux courses (ajout en 1 clic aux courses, remise « En stock » automatique dès que l'article est coché en magasin)
- **Carnet de l'appart & Checklists réutilisables** : échéances importantes & garanties (Thermomix, assurance, entretien clim/VMC…) avec **rappels email automatiques J-30/J-7**, fiches pratiques copiables en 1 clic (Wi-Fi, contacts, codes, références appareils) et checklists réutilisables (*Départ vacances*, *Valise week-end*, *Accueil invités*)
- **Rappels email automatiques** intégrés (planificateur cron interne + configuration SMTP dans l'interface + test d'envoi + aperçu en direct + historique des envois)

---

## Déploiement rapide sur VPS (Docker Compose)

### 1. Transférer le projet sur le VPS
Via `git clone` ou `scp`/`rsync` dans par exemple `/opt/benmenage`.

### 2. Configurer `.env`
```bash
cp .env.example .env
nano .env
```
Renseigne au minimum `APP_URL` (ex. `https://menage.mondomaine.fr`) et `COOKIE_SECURE=true` si tu es en HTTPS.
*(Tu peux configurer le SMTP soit dans `.env`, soit directement plus tard dans l'onglet **Rappels & Réglages** de l'interface web.)*

### 3. Lancer le conteneur
```bash
docker compose up -d --build
```
La base de données SQLite est automatiquement créée et persistée dans `./data/benmenage.db`.

### 4. Première connexion
Ouvre `http://<IP_VPS>:3000` (ou ton domaine HTTPS) : un assistant de démarrage te permet de créer **ton compte et celui de ta conjointe** en 30 secondes.

---

## Exemple de reverse proxy HTTPS

### Option A — Caddy (le plus simple, SSL automatique)
```caddyfile
menage.mondomaine.fr {
    reverse_proxy 127.0.0.1:3000
}
```

### Option B — Nginx + Certbot
```nginx
server {
    listen 80;
    server_name menage.mondomaine.fr;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```
Puis : `sudo certbot --nginx -d menage.mondomaine.fr`

---

## Configurer les emails automatiques

Dans **Rappels & Réglages**, tu peux utiliser n'importe quel serveur SMTP :
- **Gmail** : `smtp.gmail.com`, port `587`, STARTTLS (`false`), identifiant = ton adresse Gmail, mot de passe = un **Mot de passe d'application** Google (Compte Google > Sécurité > Validation en 2 étapes > Mots de passe des applications).
- **Brevo (gratuit jusqu'à 300 emails/jour)** : `smtp-relay.brevo.com`, port `587`, STARTTLS (`false`).
- **OVH** : `ssl0.ovh.net`, port `465`, SSL/TLS (`true`).

Clique ensuite sur **Tester le SMTP** pour vérifier l'envoi immédiat.

---

## Sauvegarde des données
Toutes vos données vivent dans un seul fichier SQLite :
```bash
cp data/benmenage.db data/benmenage-backup-$(date +%F).db
```

## Développement local (sans Docker)
```bash
npm run install:all
npm run build
npm start
# Ou en mode dev avec hot-reload dans deux terminaux :
# Terminal 1 : npm run dev:server
# Terminal 2 : npm run dev:client
```
