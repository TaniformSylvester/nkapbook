# NkapBook on Google Play: listing kit

Everything you need to fill in the Play Console. The app is a "Trusted Web Activity": a thin Android
wrapper around nkapbook.com, so new features reach the app without a Play Store update.

## Files in this folder

| File | Where it goes in Play Console |
|---|---|
| `icon-512.png` | Store listing → App icon (512 × 512) |
| `feature-graphic-en.png` / `-fr.png` | Store listing → Feature graphic (1024 × 500) |
| `screenshot-en-*.png` / `screenshot-fr-*.png` | Store listing → Phone screenshots (1080 × 1920), in number order |

Upload the `-en` files to the English (en-GB) listing and the `-fr` files to the French (fr-FR) listing.
The screenshots show the real app with sample data (no real group's records).

## Build the app (pwabuilder.com)

1. Open **pwabuilder.com**, type `https://nkapbook.com`, then **Package for stores → Android → Generate package**. Open **All settings** first and set:
   - Package ID: **`com.nkapbook.app`** (must be exactly this; the website checks it)
   - App name and Launcher name: **NkapBook**
   - Start URL: **`/app`**
   - Theme colour **#0B5D3B**, background **#F5F7F2**, status bar **#0B5D3B**
   - Notifications: **on** (notification delegation), so treasurer alerts work in the app
   - Signing key: **Create new**. Write the passwords down.
2. Download the zip. Inside you will find the `.aab` file (upload this to Play), the `signing.keystore` file and `signing-key-info.txt`.
   **Keep `signing.keystore` and its passwords safe and backed up (e.g. on Google Drive and a USB stick). Without them you cannot update the app.**
3. Two fingerprints go into Vercel, comma-separated, as **`ANDROID_SHA256_FINGERPRINTS`** (Project → Settings → Environment Variables, Production), then redeploy:
   - the one in `signing-key-info.txt` (SHA-256), and
   - after the first upload, the **App signing key certificate SHA-256** from Play Console → *Test and release → Setup → App integrity*. Google re-signs the app with its own key, so both are needed.
4. Check: `https://nkapbook.com/.well-known/assetlinks.json` should list `com.nkapbook.app` and both fingerprints. If the app shows an address bar at the top, a fingerprint is missing.

## Store listing (English)

**App name** (30 max): `NkapBook: Njangi & Tontine`

**Short description** (80 max):
`Clear njangi and tontine records: contributions, turns, fines and loans.`

**Full description:**

```
NkapBook keeps your njangi's records clear for everybody. No more palaver about who paid, who owes and whose turn is next.

FOR THE SECRETARY AND TREASURER
• Record contributions at the meeting with one tap, even without network. Everything saves on the phone and sends itself when network comes back.
• Turn order and payouts, with automatic dates. Bidding njangi supported.
• Several pots in one group, savings fund, share-out at the end of the year.
• Fines, loans with interest and guarantors, collections for births, deaths and events.
• A meeting summary ready to post in your WhatsApp group, approved by the officials.
• Printable meeting records and member statements.

FOR EVERY MEMBER
• Each member gets a private link on WhatsApp showing what they paid, what they owe and when their turn is. No app or account needed.
• Members confirm the money they received, and can report MoMo payments for the treasurer to confirm.

HONEST RECORDS
• Nothing is ever deleted. A mistake is corrected with a new line that says why, so everybody can trust the book.

NkapBook only keeps the records. It never holds or moves your group's money: money still goes to your treasurer by cash, MTN MoMo, Orange Money or bank.

In English, French and Pidgin. For groups in Cameroon and abroad, in FCFA, naira, cedi, pounds, euros, dollars, baht and more.

Every new group gets 2 months free.
```

## Store listing (French)

**Nom** : `NkapBook : Njangi et Tontine`

**Description courte** :
`Des comptes de tontine clairs : cotisations, tours, amendes et prêts.`

**Description complète :**

```
NkapBook garde les comptes de votre njangi ou tontine clairs pour tout le monde. Fini les palabres sur qui a payé, qui doit et à qui le tour.

POUR LE SECRÉTAIRE ET LE TRÉSORIER
• Enregistrez les cotisations en réunion d'un seul geste, même sans réseau. Tout est gardé sur le téléphone et s'envoie quand le réseau revient.
• Ordre de passage et versements, avec les dates automatiques. Tontine aux enchères possible.
• Plusieurs caisses dans un groupe, épargne, partage en fin d'année.
• Amendes, prêts avec intérêts et avalistes, collectes pour naissances, décès et événements.
• Un résumé de réunion prêt à envoyer dans votre groupe WhatsApp, approuvé par le bureau.
• Procès-verbaux et relevés des membres à imprimer.

POUR CHAQUE MEMBRE
• Chaque membre reçoit un lien privé sur WhatsApp : ce qu'il a payé, ce qu'il doit et la date de son tour. Sans appli ni compte.
• Les membres confirment l'argent reçu et peuvent signaler un paiement MoMo, que le trésorier confirme.

DES COMPTES HONNÊTES
• Rien n'est jamais effacé. Une erreur se corrige par une nouvelle ligne qui dit pourquoi : tout le monde peut faire confiance au registre.

NkapBook ne fait que tenir les comptes. Il ne détient ni ne transfère jamais l'argent du groupe : l'argent va toujours au trésorier, en espèces, MTN MoMo, Orange Money ou par banque.

En anglais, français et pidgin. Pour les groupes au Cameroun et à l'étranger, en FCFA, naira, cedi, livres, euros, dollars, bahts et plus.

Chaque nouveau groupe a 2 mois gratuits.
```

## Other Play Console answers

- **App category:** Finance. **Tags:** savings, budgeting / personal finance.
- **Contact details:** email `support@nkapbook.com`, website `https://nkapbook.com`.
- **Privacy policy URL:** `https://nkapbook.com/privacy`
- **Terms of Service URL** (asked for traders, on the App content page): `https://nkapbook.com/terms`
- **App access:** "All or some functionality is restricted". Sign-in uses an SMS code to a real phone number, so give Google a way in: either a test number with a fixed code (Supabase → Authentication → Phone → test numbers) in a **demo group only**, with instructions "Enter phone 6xx xxx xxx, code 123456". Remove it again after review if you like.
- **Ads:** No ads.
- **Content rating questionnaire:** Category "Utility, productivity, communication or other". Answer **No** to violence, sexuality, language, drugs, gambling. Users can interact? **No** (no chat between users). Shares location? **No**. Digital purchases? **No**. Expected rating: Everyone / PEGI 3.
- **Target audience:** 18 and over.
- **Financial features declaration:** NkapBook does **not** lend money, hold money or make payments. Choose the option for apps without these features (or "Other" and write: "Record-keeping for savings groups. The app does not provide loans, hold funds or process payments; loans shown are between members of a group, recorded by the group.").
- **Government app:** No. **News app:** No. **Health:** No.
- **Data deletion URL** (asked in Data safety): `https://nkapbook.com/privacy#delete`

## Data safety form

Matches the privacy policy at nkapbook.com/privacy. Answer:

- Does your app collect or share any of the required user data types? **Yes**
- Is all user data encrypted in transit? **Yes**
- Do you provide a way for users to request that their data is deleted? **Yes** (link above)
- Data **shared** with third parties: **None** (Supabase, Vercel, Twilio, Zoho are service providers, which Google does not count as sharing).

Data **collected** (for each: not processed ephemerally; tick "required" or "optional" as shown):

| Data type | Why | Required? |
|---|---|---|
| Personal info → **Phone number** | App functionality, Account management (sign-in for officials; members' numbers for WhatsApp links) | Required for officials |
| Personal info → **Name** | App functionality (members' names in the group's book) | Required |
| Financial info → **Other financial info** | App functionality (contributions, payouts, fines, loans, MoMo references) | Required |
| Financial info → **Purchase history** | Account management (the group's NkapBook subscription payments) | Optional |
| Device or other IDs | App functionality (push alerts for officials who turn them on) | Optional |

Not collected: location, contacts, photos, files, messages, health, web browsing, app activity/analytics, crash logs, advertising ID.
