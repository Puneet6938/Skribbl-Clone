import mongoose from 'mongoose';

let connectionPromise = null;

export function connectMongo() {
  if (!process.env.MONGO_URI) {
    console.log('MongoDB disabled: MONGO_URI is not set. Gameplay will use in-memory state.');
    return Promise.resolve(false);
  }

  if (!connectionPromise) {
    connectionPromise = mongoose
      .connect(process.env.MONGO_URI, {
        serverSelectionTimeoutMS: 7000
      })
      .then(() => {
        console.log('MongoDB connected');
        return true;
      })
      .catch((error) => {
        connectionPromise = null;
        console.warn(`MongoDB unavailable: ${error.message}`);
        return false;
      });
  }

  return connectionPromise;
}

export function isMongoReady() {
  return mongoose.connection.readyState === 1;
}
