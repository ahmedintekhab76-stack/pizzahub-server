import { ObjectId } from "./db.js";

export const CATEGORIES = [
  "Classic Pizzas",
  "Vegetarian Pizzas",
  "Meat Lovers",
  "Specialty / Gourmet Pizzas",
  "Sides & Appetizers",
  "Beverages & Desserts",
];

export const FREE_LIMIT = 3;

// An error that carries an HTTP status code (400, 403, 404 ...)
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Convert a string to a MongoDB ObjectId, or answer 404 if it is not valid
export function toId(value) {
  if (!/^[a-f0-9]{24}$/i.test(String(value))) {
    throw new HttpError(404, "Record not found (invalid ID)");
  }
  return new ObjectId(String(value));
}

// Check that a text field exists and has a sensible length
export function text(value, label, { max = 200, required = true } = {}) {
  const result = typeof value === "string" ? value.trim() : "";
  if (required && !result) throw new HttpError(400, `${label} is required`);
  if (result.length > max) throw new HttpError(400, `${label} is too long (max ${max})`);
  return result;
}

// Stops characters like . * ( ) in a search box from breaking the regex
export function searchRegex(value) {
  const safe = String(value).slice(0, 60).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return { $regex: safe, $options: "i" };
}

export function isPremium(user) {
  return (
    user?.subscriptionPlan === "premium" &&
    user.subscriptionExpiresAt &&
    new Date(user.subscriptionExpiresAt) > new Date()
  );
}
