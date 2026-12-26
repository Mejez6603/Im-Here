# I'm-Here

Open source live location sharing for couples. Android app first, web based, hosted on Vercel, data in Firebase.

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

## Notifications when the app is closed
Messages, photos, Love Taps, I'm Here, SOS and place alerts can reach the Android app even when it is not running. Until these steps are done, notifications only show while the app is alive in the background.
1. In the Firebase console add an Android app with the package name `app.imhere`.
2. Copy its App ID, API key and Cloud Messaging sender ID into `fcm_app_id`, `fcm_api_key` and `fcm_sender_id` in `android/app/build.gradle`, then push.
3. The website sends them through `api/notify.js` on Vercel, using the same `FIREBASE_SERVICE_ACCOUNT` as password recovery.

The notification never contains the message text: it stays end-to-end encrypted.

## Signed release build
Run this once on your own computer and follow what it prints (two GitHub secrets). Keep the keystore safe and never commit it.

    powershell -ExecutionPolicy Bypass -File tools\make-signing-key.ps1

With the secrets set, GitHub builds a signed release APK that updates over the previous one. Uninstall the old debug app once before installing the first signed one.

## More
- Chat shows **Seen** and lets you react to your partner's messages.
- **Are you OK?** asks for a one-tap answer; your partner is also told when your phone drops to 15% battery.
- **Memories** pins a note and photo to a spot on your shared map (encrypted).
- The Android app offers an **Update** button when a newer APK is published. To host your own copy, change the repository name in `js/update.js`.

## Photos
The camera button in the chat sends a picture. It is shrunk on the phone (about 300 KB at most), end-to-end encrypted and stored in the Realtime Database. The free plan holds 1 GB, so your own photos are deleted once their message is older than the newest 100.
After changing `database.rules.json`, publish it in the Firebase console.

## Sharing the app
Open `get.html` on the website (`/get.html`) for a QR code and a button that download the newest APK.
To host your own copy, change the link in `get.html`.

## Security
- Chat, Love Taps, I'm Here, SOS, places, memories, mood and the anniversary date are end-to-end encrypted (ECDH P-256 and AES-GCM in the browser). The database stores only scrambled text.
- Compare the security code at the top of the chat on both phones. It should be the same.
- A password reset creates a new key, so older messages, photos, places and profiles can no longer be opened.
- Signed-in users can change their security questions under their profile. After a reset, the next login shows a warning.
- Not end-to-end encrypted: live location, location history, profile photos and usernames. Database rules limit them to the two partners (usernames: any signed-in user).
- A weak password weakens the encryption. Whoever controls the hosted web files could change the code, so protect the GitHub and Vercel accounts.

## Credits
Animated emoji: [Noto Emoji Animation](https://googlefonts.github.io/noto-emoji-animation/) by Google, CC BY 4.0. Map data: (c) OpenStreetMap contributors.
