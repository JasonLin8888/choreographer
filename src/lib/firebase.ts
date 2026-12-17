import { initializeApp, type FirebaseApp } from "firebase/app";

// The Firebase project (choreographer-softwa), for the shared dance and live comments (part 2 of sharing). Its settings
// come from .env.local (see .env.example); they aren't secrets, since every visitor's browser needs them: Firestore's
// security rules are what keep the data safe. Firebase's Analytics (visitor tracking) is left out on purpose.

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

export const firebaseConfigured = Boolean(config.apiKey && config.projectId);

let app: FirebaseApp | null = null;
export function firebaseApp(): FirebaseApp {
  if (!firebaseConfigured) throw new Error("Firebase isn't set up: add the VITE_FIREBASE_ settings to .env.local.");
  app ??= initializeApp(config);
  return app;
}
