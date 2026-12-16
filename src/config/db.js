import mongoose from 'mongoose';

mongoose.set('strictQuery', true);

if (!globalThis.__mongooseConnectionPromise) globalThis.__mongooseConnectionPromise = null;

mongoose.connection.on('disconnected', () => {
  globalThis.__mongooseConnectionPromise = null;
});

export async function connectDB() {
  if (mongoose.connection.readyState === 1) return mongoose.connection;
  if (!process.env.MONGODB_URI) throw new Error('Missing MONGODB_URI');

  if (!globalThis.__mongooseConnectionPromise) {
    globalThis.__mongooseConnectionPromise = mongoose
      .connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 })
      .then(() => {
        console.log('MongoDB connected');
        return mongoose.connection;
      })
      .catch((err) => {
        globalThis.__mongooseConnectionPromise = null;
        throw err;
      });
  }

  return globalThis.__mongooseConnectionPromise;
}
