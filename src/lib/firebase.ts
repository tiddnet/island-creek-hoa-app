// Firebase web config is public by design: it identifies the project to the
// client SDK and grants no access. Access control is firestore.rules.
// See docs/ARCHITECTURE.md ("Is the Firebase config a secret?").
import { initializeApp } from "firebase/app"
import { getFirestore } from "firebase/firestore"

const firebaseConfig = {
  apiKey: "AIzaSyC9-lfNCg11ggLEu_yzioeZYTsHH5xDrS4",
  authDomain: "island-creek-hoa.firebaseapp.com",
  projectId: "island-creek-hoa",
  storageBucket: "island-creek-hoa.firebasestorage.app",
  messagingSenderId: "401637653875",
  appId: "1:401637653875:web:f1782cd09cc889dfbbd906",
}

export const app = initializeApp(firebaseConfig)
export const db = getFirestore(app)
