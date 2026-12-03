# leyke-platform

Static site (HTML/CSS/JS) + Firebase Auth/Firestore (project `leyke-495c7`) on Vercel.

## Run
1. Firebase console → Project settings → Web app → paste values into `firebase-config.js`.
2. Authentication → Sign-in method → enable Email/Password. Authorized domains → add `leyke.co.ke`.
3. Firestore → create database. Deploy rules: `npx firebase-tools deploy --only firestore`.
4. Push to a feature branch; Vercel preview builds it (framework preset: Other, no build command, output `.`).

## Data
- `listings/{id}`: `status:"published"`, `type:"product"|"service"`, `name`, `description`, `businessName`, `category`. Admin-written only.
- `applications/{id}`: created by the form with `status:"REGISTERED"`. Admin moves status onward.
- Admin = custom claim `admin: true` (set via Admin SDK/CLI), never from the client.
