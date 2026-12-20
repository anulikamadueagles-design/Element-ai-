import { getApp, getApps, initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from "firebase/auth";
import firebaseConfig from "../../firebase-applet-config.json";

function getFirebaseClientAuth() {
  if (!firebaseConfig?.projectId || firebaseConfig.projectId === "remixed-project-id") {
    throw new Error("Google sign-in is not configured for this project.");
  }
  const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
  return getAuth(app);
}

export async function signInWithGoogle(): Promise<string> {
  const auth = getFirebaseClientAuth();
  const provider = new GoogleAuthProvider();
  provider.addScope("https://www.googleapis.com/auth/userinfo.email");
  provider.addScope("https://www.googleapis.com/auth/userinfo.profile");
  const cred = await signInWithPopup(auth, provider);
  return await cred.user.getIdToken();
}

export async function firebaseSignOut(): Promise<void> {
  try {
    if (!getApps().length) return;
    await signOut(getAuth(getApp()));
  } catch {
    // non-fatal
  }
}
