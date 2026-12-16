// Firebase web settings: Firebase console > Project settings > Your apps > Web app.
// These values identify the project and are not secrets; database.rules.json protects the data.
// While apiKey is empty the app runs in demo mode (data stays in this browser).
export const firebaseConfig = {
  apiKey: "AIzaSyBj_vRxnbXANUYnU17GfI9zvPfpBK6_GUg",
  authDomain: "im-here-ff55a.firebaseapp.com",
  databaseURL: "https://im-here-ff55a-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "im-here-ff55a",
  appId: "1:638280040979:web:4211019373e67a6c9b75e6"
};

// Usernames become accounts such as name@users.example.com. example.com is reserved and
// receives no mail, so nobody can take over an account with a password reset email.
export const EMAIL_DOMAIN = "users.example.com";
