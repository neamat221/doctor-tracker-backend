import 'dotenv/config';
import app from './app.js';
import { connectDB } from './config/db.js';
import { getFirebaseApp } from './config/firebase.js';

for (const k of ['MONGODB_URI', 'JWT_SECRET']) {
  if (!process.env[k]) {
    console.error(`Missing ${k}. Copy .env.example to .env and fill it in.`);
    process.exit(1);
  }
}

const hasFirebaseConfig = process.env.FIREBASE_SERVICE_ACCOUNT || process.env.FIREBASE_PROJECT_ID;
if (hasFirebaseConfig) {
  try {
    getFirebaseApp();
    console.log('Firebase Admin connected');
  } catch (e) {
    console.error('Firebase init failed:', e.message);
  }
} else {
  console.warn('Firebase Admin not configured; Firebase token login disabled');
}

const port = process.env.PORT || 5000;
connectDB()
  .then(() => app.listen(port, () => console.log(`API running on http://localhost:${port}`)))
  .catch((e) => {
    console.error('Database connection failed:', e.message);
    process.exit(1);
  });
