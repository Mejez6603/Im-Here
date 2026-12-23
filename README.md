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
- Done: accounts, password recovery, pairing, live map, pause and disconnect, encrypted chat, Love Taps, I'm Here, SOS, Places, mood, anniversary (web).
- The web page only tracks while it is open. The Android app also tracks in the background.

## Android app
The app is a small shell around the website (folder `android/`), so website updates reach it without reinstalling.
The native part keeps sharing your location with the screen off or the app swiped away, restarts it after a reboot, and shows notifications. A notification stays visible while sharing.

1. Push to GitHub. The "Build Android app" action builds `Im-Here.apk` and publishes it under Releases.
2. On the phone, download the APK, open it and allow installing from your browser.
3. Allow location and notifications, choose "Allow all the time", and let it run in the background when asked.

Sharing stops when you pause, disconnect or log out. It also stops if the phone is off or offline, or you "Force stop" the app. Some brands (Xiaomi, Oppo, Vivo, Huawei, realme) close background apps: turn on "Autostart" for I'm-Here in the phone settings.
To host your own copy, change `web_url` in `android/app/build.gradle`.

## Photos
The camera button in the chat sends a picture. It is shrunk on the phone (about 300 KB at most), end-to-end encrypted and stored in the Realtime Database. The free plan holds 1 GB, so very old photos will eventually need deleting.
After changing `database.rules.json`, publish it in the Firebase console.

## Sharing the app
Open `get.html` on the website (`/get.html`) for a QR code and a button that download the newest APK.
To host your own copy, change the link in `get.html`.

## Security
- Chat, Love Taps, I'm Here, SOS, places, mood and the anniversary date are end-to-end encrypted (ECDH P-256 and AES-GCM in the browser). The database stores only scrambled text.
- Compare the security code at the top of the chat on both phones. It should be the same.
- A password reset creates a new key, so older messages can no longer be opened.
- Not end-to-end encrypted: live location, location history, profile photos and usernames. Database rules limit them to the two partners (usernames: any signed-in user).
- A weak password weakens the encryption. Whoever controls the hosted web files could change the code, so protect the GitHub and Vercel accounts.

## Credits
Animated emoji: [Noto Emoji Animation](https://googlefonts.github.io/noto-emoji-animation/) by Google, CC BY 4.0. Map data: (c) OpenStreetMap contributors.
