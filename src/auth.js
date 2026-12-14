import { createRemoteJWKSet, jwtVerify } from "jose";
import { users } from "./db.js";
import { HttpError, toId } from "./helpers.js";

const clientUrl = () => process.env.CLIENT_URL.replace(/\/$/, "");

let jwks; // public keys of Better Auth, downloaded once and cached

// Middleware 1: check the JWT sent as "Authorization: Bearer <token>"
export async function verifyToken(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) throw new HttpError(401, "Please sign in first");

  jwks ??= createRemoteJWKSet(new URL(`${clientUrl()}/api/auth/jwks`));

  let payload;
  try {
    ({ payload } = await jwtVerify(token, jwks, {
      issuer: clientUrl(),
      audience: clientUrl(),
    }));
  } catch {
    throw new HttpError(401, "Invalid or expired token. Please sign in again.");
  }

  // Never trust role from the client or an old token: read it from the database
  const user = await users.findOne({ _id: toId(payload.sub) });
  if (!user) throw new HttpError(401, "User not found");
  if (user.isBlocked) throw new HttpError(403, "Your account is blocked");

  req.user = user;
  next();
}

// Middleware 2: allow only the given roles
export const requireRole = (...roles) => (req, res, next) => {
  if (!roles.includes(req.user.role)) {
    throw new HttpError(403, "You do not have permission to do this");
  }
  next();
};
