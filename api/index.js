import 'dotenv/config';
import app from '../src/app.js';
import { connectDB } from '../src/config/db.js';
import { getFirebaseApp } from '../src/config/firebase.js';

const REQUIRED_ENV = ['MONGODB_URI', 'JWT_SECRET'];

let initPromise;

async function initialize() {
  const missing = REQUIRED_ENV.filter((key) => !process.env[key]);
  if (missing.length) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  await connectDB();

  if (process.env.FIREBASE_SERVICE_ACCOUNT || process.env.FIREBASE_PROJECT_ID) {
    try {
      getFirebaseApp();
    } catch (err) {
      console.error('Firebase Admin init failed:', err.message);
    }
  }
}

function ensureInitialized() {
  if (!initPromise) {
    initPromise = initialize().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

export default async function handler(req, res) {
  try {
    await ensureInitialized();
    await connectDB();
  } catch (err) {
    console.error('Vercel function initialization failed:', err);
    if (!res.headersSent) {
      res.statusCode = 503;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          message: 'Service is temporarily unavailable. Please try again later.',
          code: 'SERVICE_UNAVAILABLE',
        })
      );
    }
    return;
  }

  return app(req, res);
}
