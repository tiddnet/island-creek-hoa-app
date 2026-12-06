import { useEffect, useState } from "react"
import {
  getAuth, connectAuthEmulator, onAuthStateChanged, sendSignInLinkToEmail, isSignInWithEmailLink, signInWithEmailLink, signOut,
  type User,
} from "firebase/auth"
import { app, useEmulator } from "@/lib/firebase"

// Passwordless email-link login. Needs "Email link (passwordless sign-in)" turned on in
// Firebase Console -> Authentication -> Sign-in method, and the site's domain listed under
// Authentication -> Settings -> Authorized domains.
export const auth = getAuth(app)
if (useEmulator) connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true })
const EMAIL_KEY = "icHoaLoginEmail"

export function useUser() {
  const [user, setUser] = useState<User | null | undefined>(undefined)
  useEffect(() => onAuthStateChanged(auth, setUser), [])
  return user
}

/** Emails a one-time login link that returns to the current page. */
export async function emailLoginLink(email: string) {
  // Returns to this exact page, query string included (for example bid.html?p=<id>).
  await sendSignInLinkToEmail(auth, email, { url: location.origin + location.pathname + location.search, handleCodeInApp: true })
  localStorage.setItem(EMAIL_KEY, email)
}

export const arrivedFromLoginLink = () => isSignInWithEmailLink(auth, location.href)
export const rememberedEmail = () => localStorage.getItem(EMAIL_KEY)

/** Finishes a login from the emailed link; the email must match the one the link was sent to. */
export async function finishLogin(email: string) {
  await signInWithEmailLink(auth, email, location.href)
  localStorage.removeItem(EMAIL_KEY)
  // Drop the one-time login parameters, keep the page's own.
  const params = new URLSearchParams(location.search)
  for (const k of ["apiKey", "oobCode", "mode", "lang", "continueUrl", "tenantId"]) params.delete(k)
  const q = params.toString()
  history.replaceState(null, "", location.pathname + (q ? `?${q}` : ""))
}

export const logOut = () => signOut(auth)
