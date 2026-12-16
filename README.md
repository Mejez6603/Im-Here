# I'm-Here

Open source live location sharing for couples. Android app first (not yet built), web based, hosted on Vercel, data in Firebase.

**Consent:** location is shared only after both people connect. Either one can pause or disconnect at any time,
and the app shows when sharing is on. Do not use or change this project to track someone without their knowledge.

## Try it on your computer
    powershell -ExecutionPolicy Bypass -File tools\serve.ps1
Open http://localhost:8780 in two tabs. With `js/config.js` empty it runs in demo mode: two tabs act as two people,
and data stays in that browser. Demo mode does not enforce any security rules.

## Set up your own server
1. Create a Firebase project. Turn on Authentication > Email/Password, and create a Realtime Database.
2. Paste the contents of `database.rules.json` into the database Rules tab and publish.
3. Put the web app settings in `js/config.js`.
4. Push to GitHub and import the repository in Vercel.
5. In Vercel add `FIREBASE_SERVICE_ACCOUNT` (the service account JSON) and `FIREBASE_DATABASE_URL`.
   Never commit the service account file.

## Status
- Done: accounts, password recovery, pairing, live map, pause and disconnect (web).
- Not yet: Android app with background GPS. The web page only tracks while it is open.

## Credits
Animated emoji: [Noto Emoji Animation](https://googlefonts.github.io/noto-emoji-animation/) by Google, CC BY 4.0. Map data: (c) OpenStreetMap contributors.
