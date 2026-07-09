"use client";

import { getApp, getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { connectAuthEmulator, getAuth, type Auth } from "firebase/auth";

/**
 * Browser-side Firebase app, used only for authentication (sign in/up). The
 * ID token it mints is exchanged server-side for an httpOnly session cookie —
 * the client never talks to Firestore directly.
 *
 * In dev it points at the Auth emulator; in production these come from
 * NEXT_PUBLIC_FIREBASE_* env vars.
 */
const config = {
  apiKey: process.env["NEXT_PUBLIC_FIREBASE_API_KEY"] ?? "demo-api-key",
  authDomain: process.env["NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN"] ?? "demo-launchsoftly.firebaseapp.com",
  projectId: process.env["NEXT_PUBLIC_FIREBASE_PROJECT_ID"] ?? "demo-launchsoftly",
};

const AUTH_EMULATOR_URL = process.env["NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_URL"] ?? "http://127.0.0.1:9099";

let authInstance: Auth | null = null;

export function firebaseAuth(): Auth {
  const app: FirebaseApp = getApps().length ? getApp() : initializeApp(config);
  if (!authInstance) {
    authInstance = getAuth(app);
    // Connect to the emulator unless real credentials are configured.
    if (!process.env["NEXT_PUBLIC_FIREBASE_API_KEY"]) {
      connectAuthEmulator(authInstance, AUTH_EMULATOR_URL, { disableWarnings: true });
    }
  }
  return authInstance;
}
