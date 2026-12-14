import { MongoClient, ObjectId } from "mongodb";

// One client is reused for every request (important for serverless functions)
const client = new MongoClient(process.env.MONGODB_URI);

export const db = client.db(process.env.DB_NAME || "pizzahub");

// "users" is created by Better Auth (on the client side). The other three are ours.
export const users = db.collection("users");
export const menuItems = db.collection("menuItems");
export const orders = db.collection("orders");
export const transactions = db.collection("transactions");

export { ObjectId };
