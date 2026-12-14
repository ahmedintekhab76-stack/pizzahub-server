import { Router } from "express";
import { users } from "../db.js";
import { verifyToken } from "../auth.js";
import { HttpError, text } from "../helpers.js";

const router = Router();

// A new Google user chooses Vendor or Customer exactly once
router.patch("/role", verifyToken, async (req, res) => {
  if (!req.user.needsRole) throw new HttpError(403, "Your role is already set");
  const role = req.body?.role;
  if (!["vendor", "customer"].includes(role)) throw new HttpError(400, "Choose Vendor or Customer");

  const update = { role, needsRole: false };
  if (role === "vendor") {
    update.businessName = text(req.body.businessName, "Restaurant name", { max: 80 });
  }
  await users.updateOne({ _id: req.user._id }, { $set: update });
  res.json({ role });
});

export default router;
